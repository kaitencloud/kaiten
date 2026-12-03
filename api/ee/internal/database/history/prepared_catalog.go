package history

import (
	"context"
	"slices"

	"github.com/jackc/pgx/v5"
)

// This is intentionally separate from legacy preflight. Adding these
// relations to the migration allowlist would change which stores Goose may
// touch. Only here is the exact additive candidate catalog expected.
// Use pg_catalog and qualified relation keys, not information_schema views
// whose visibility depends on SELECT privileges on application columns.
const preparedCatalogSQL = `
SELECT n.nspname::text, c.relname::text,
       c.relkind = 'r' AND c.relpersistence = 'p' AND NOT c.relispartition
       AND NOT c.relrowsecurity AND NOT c.relforcerowsecurity
       AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_inherits h WHERE h.inhrelid = c.oid OR h.inhparent = c.oid)
       AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger t WHERE t.tgrelid = c.oid)
       AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_rewrite r WHERE r.ev_class = c.oid)
       AND (n.nspname <> 'kaiten_ee_delivery' OR NOT EXISTS (
           SELECT 1 FROM pg_catalog.aclexplode(n.nspacl) AS acl WHERE acl.grantee = 0
           UNION ALL SELECT 1 FROM pg_catalog.aclexplode(c.relacl) AS acl WHERE acl.grantee = 0
           UNION ALL SELECT 1 FROM pg_catalog.pg_attribute a
             CROSS JOIN LATERAL pg_catalog.aclexplode(a.attacl) AS acl
             WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped AND acl.grantee = 0)),
       ARRAY(SELECT a.attname::text || ':' || pg_catalog.format_type(a.atttypid, a.atttypmod)
                    || CASE WHEN a.attnotnull THEN '!' ELSE '' END
                    || CASE a.attcollation WHEN 0 THEN ''
                           WHEN 'pg_catalog."C"'::regcollation THEN '@C'
                           WHEN 'pg_catalog."default"'::regcollation THEN '@default' ELSE '@other' END
                    || CASE WHEN a.attidentity = 'd' THEN '#identity'
                            WHEN a.attidentity <> '' OR a.attgenerated <> '' THEN '#other' ELSE '' END
                    || COALESCE('=' || pg_catalog.pg_get_expr(d.adbin, c.oid), '')
             FROM pg_catalog.pg_attribute a
             LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
             WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped),
       ARRAY(SELECT CASE WHEN NOT k.convalidated OR k.condeferrable OR k.condeferred
                                  OR NOT k.conislocal OR k.coninhcount <> 0 THEN '?'
                         WHEN k.contype = 'c' AND NOT k.connoinherit THEN 'check:' || pg_catalog.pg_get_expr(k.conbin, c.oid)
                         WHEN k.contype IN ('p','u') THEN k.contype::text || ':' || k.conindid::regclass::text
                         ELSE '?' END
             FROM pg_catalog.pg_constraint k WHERE k.conrelid = c.oid),
       ARRAY(SELECT CASE WHEN ins.oid = n.oid AND idx.relkind = 'i' AND am.amname = 'btree' AND i.indisunique
                               AND i.indimmediate AND i.indisvalid AND i.indisready AND i.indislive
                               AND NOT i.indisexclusion AND NOT i.indnullsnotdistinct
                               AND i.indexprs IS NULL AND i.indnatts = i.indnkeyatts
                               AND NOT EXISTS (
                                   SELECT 1 FROM pg_catalog.unnest(i.indkey) WITH ORDINALITY AS key(attnum, ord)
                                   LEFT JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid AND a.attnum = key.attnum
                                   LEFT JOIN pg_catalog.pg_opclass opc ON opc.oid = i.indclass[(key.ord - 1)::integer]
                                   WHERE a.attnum IS NULL OR a.attisdropped OR opc.opcdefault IS NOT TRUE
                                      OR opc.opcnamespace <> 'pg_catalog'::regnamespace
                                      OR i.indcollation[(key.ord - 1)::integer] <> a.attcollation
                                      OR i.indoption[(key.ord - 1)::integer] <> 0)
                         THEN idx.relname::text || CASE WHEN i.indisprimary THEN ':p:' ELSE ':u:' END
                              || (SELECT pg_catalog.string_agg(a.attname::text, ',' ORDER BY key.ord)
                                  FROM pg_catalog.unnest(i.indkey) WITH ORDINALITY AS key(attnum, ord)
                                  JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid AND a.attnum = key.attnum)
                              || COALESCE(' WHERE ' || pg_catalog.pg_get_expr(i.indpred, c.oid), '')
                         ELSE '?' END
             FROM pg_catalog.pg_index i
             JOIN pg_catalog.pg_class idx ON idx.oid = i.indexrelid
             JOIN pg_catalog.pg_namespace ins ON ins.oid = idx.relnamespace
             JOIN pg_catalog.pg_am am ON am.oid = idx.relam
             WHERE i.indrelid = c.oid)
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
  AND (c.relkind IN ('r', 'p', 'f', 'v', 'm') OR (n.nspname = 'kaiten_ee_delivery' AND c.relkind NOT IN ('i', 'I')))
LIMIT $1`

type qualifiedTable struct{ schema, name string }

type preparedShape struct {
	columns, constraints, indexes []string
}

func checkPreparedCatalog(ctx context.Context, tx pgx.Tx) error {
	rows, err := tx.Query(ctx, preparedCatalogSQL, len(preparedTables)+1)
	if err != nil {
		return err
	}
	defer rows.Close()
	seen := make(map[qualifiedTable]bool, len(preparedTables))
	for rows.Next() {
		var table qualifiedTable
		var plain bool
		var got preparedShape
		if err := rows.Scan(&table.schema, &table.name, &plain, &got.columns, &got.constraints, &got.indexes); err != nil {
			return err
		}
		want, ok := preparedTables[table]
		if !ok || !plain || seen[table] ||
			!sameCatalogSet(got.columns, want.columns) ||
			!sameCatalogSet(got.constraints, want.constraints) ||
			!sameCatalogSet(got.indexes, want.indexes) {
			return errPreparedCatalog
		}
		seen[table] = true
	}
	if err := rows.Err(); err != nil {
		return err
	}
	if len(seen) != len(preparedTables) {
		return errPreparedCatalog
	}
	return nil
}

// A multiset comparison rejects duplicates and extras. Sort only the scanned
// slices, not the shared manifest. Catalog row/array ordering is immaterial.
func sameCatalogSet(got, sortedWant []string) bool {
	slices.Sort(got)
	return slices.Equal(got, sortedWant)
}
