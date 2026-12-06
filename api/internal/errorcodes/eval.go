package errorcodes

import (
	"go/ast"
	"go/token"
	"go/types"
	"slices"

	"golang.org/x/tools/go/packages"
)

// maxExpansion bounds the codes one expression may expand to: a product of
// two long lists is not a code table, it is something the reading misjudged.
const maxExpansion = 64

// evalStrings is every constant string expr can take, when it can be known: a
// constant, a concatenation of such, a range variable over a literal of
// constants, a local variable only ever assigned constants, or a struct field
// that composite literals only ever set to constants.
func evalStrings(info *types.Info, expr ast.Expr, stack []ast.Node, fields map[*types.Var][]string) ([]string, bool) {
	if v, ok := stringConst(info, expr); ok {
		return []string{v}, true
	}
	switch e := ast.Unparen(expr).(type) {
	case *ast.BinaryExpr:
		if e.Op != token.ADD {
			return nil, false
		}
		l, ok1 := evalStrings(info, e.X, stack, fields)
		r, ok2 := evalStrings(info, e.Y, stack, fields)
		if !ok1 || !ok2 || len(l)*len(r) > maxExpansion {
			return nil, false
		}
		var out []string
		for _, a := range l {
			for _, b := range r {
				out = append(out, a+b)
			}
		}
		return out, true
	case *ast.SelectorExpr:
		if v, ok := info.Uses[e.Sel].(*types.Var); ok && v.IsField() {
			vals, ok := fields[v]
			return vals, ok && len(vals) > 0 && len(vals) <= maxExpansion
		}
	case *ast.Ident:
		v, ok := info.Uses[e].(*types.Var)
		if !ok || v.IsField() {
			return nil, false
		}
		if vals, ok, found := rangeStrings(info, v, stack); found {
			return vals, ok
		}
		return localStrings(info, v, stack)
	}
	return nil, false
}

// rangeStrings is the constants a range variable takes over a literal;
// found is false when v is not the value variable of an enclosing range.
func rangeStrings(info *types.Info, v *types.Var, stack []ast.Node) (vals []string, ok, found bool) {
	for i := len(stack) - 1; i >= 0; i-- {
		rs, isRange := stack[i].(*ast.RangeStmt)
		if !isRange {
			continue
		}
		if id, _ := rs.Value.(*ast.Ident); id == nil || info.Defs[id] != v {
			continue
		}
		lit, isLit := rs.X.(*ast.CompositeLit)
		if !isLit {
			return nil, false, true
		}
		for _, elt := range lit.Elts {
			s, ok := stringConst(info, elt)
			if !ok {
				return nil, false, true
			}
			vals = append(vals, s)
		}
		return vals, len(vals) > 0, true
	}
	return nil, false, false
}

// localStrings is the constants a local variable of the outermost function is
// assigned, when it is assigned nothing else and its address is never taken.
func localStrings(info *types.Info, v *types.Var, stack []ast.Node) ([]string, bool) {
	var body ast.Node
	for _, n := range stack {
		if fd, ok := n.(*ast.FuncDecl); ok && fd.Body != nil {
			body = fd.Body
			break
		}
	}
	if body == nil {
		return nil, false
	}
	var out []string
	okAll := true
	add := func(s string) {
		if !slices.Contains(out, s) {
			out = append(out, s)
		}
	}
	ast.Inspect(body, func(n ast.Node) bool {
		switch n := n.(type) {
		case *ast.AssignStmt:
			for i, lhs := range n.Lhs {
				id, _ := lhs.(*ast.Ident)
				if id == nil || (info.Uses[id] != v && info.Defs[id] != v) {
					continue
				}
				if n.Tok != token.ASSIGN && n.Tok != token.DEFINE || len(n.Lhs) != len(n.Rhs) {
					okAll = false
					continue
				}
				s, ok := stringConst(info, n.Rhs[i])
				if !ok {
					okAll = false
					continue
				}
				add(s)
			}
		case *ast.ValueSpec:
			for i, id := range n.Names {
				if info.Defs[id] != v {
					continue
				}
				if i >= len(n.Values) {
					okAll = false
					continue
				}
				s, ok := stringConst(info, n.Values[i])
				if !ok {
					okAll = false
					continue
				}
				add(s)
			}
		case *ast.UnaryExpr:
			if id, _ := n.X.(*ast.Ident); id != nil && n.Op == token.AND && info.Uses[id] == v {
				okAll = false
			}
		}
		return true
	})
	return out, okAll && len(out) > 0 && len(out) <= maxExpansion
}

// collectFieldConsts gathers the constant strings assigned to each struct field
// by keyed composite literals (Transition{Operation: "ArchiveAddon", ...}), so a
// code read from t.Operation + ".NotFound" can be expanded. A field that
// anything else can set (a parameter, a decoder, a positional literal) names
// more than the constants: it is left unresolved rather than guessed.
func (b *builder) collectFieldConsts(pkgs []*packages.Package) {
	fc := b.fieldConsts
	tainted := map[*types.Var]bool{}
	add := func(f *types.Var, v string) {
		if !slices.Contains(fc[f], v) {
			fc[f] = append(fc[f], v)
		}
	}
	for _, pkg := range pkgs {
		info := pkg.TypesInfo
		for _, file := range pkg.Syntax {
			ast.Inspect(file, func(n ast.Node) bool {
				switch n := n.(type) {
				case *ast.CompositeLit:
					for i, elt := range n.Elts {
						kv, ok := elt.(*ast.KeyValueExpr)
						if !ok {
							// A positional literal sets every field: none can be trusted.
							if st, ok := info.TypeOf(n).Underlying().(*types.Struct); ok && i < st.NumFields() {
								tainted[st.Field(i)] = true
							}
							continue
						}
						key, _ := kv.Key.(*ast.Ident)
						if key == nil {
							continue
						}
						if f, ok := info.Uses[key].(*types.Var); ok && f.IsField() {
							if v, ok := stringConst(info, kv.Value); ok {
								add(f, v)
							} else {
								tainted[f] = true
							}
						}
					}
				case *ast.AssignStmt:
					for i, lhs := range n.Lhs {
						sel, ok := lhs.(*ast.SelectorExpr)
						if !ok {
							continue
						}
						f, ok := info.Uses[sel.Sel].(*types.Var)
						if !ok || !f.IsField() {
							continue
						}
						if n.Tok == token.ASSIGN && len(n.Lhs) == len(n.Rhs) {
							if v, ok := stringConst(info, n.Rhs[i]); ok {
								add(f, v)
								continue
							}
						}
						tainted[f] = true
					}
				}
				return true
			})
		}
	}
	for f := range tainted {
		delete(fc, f)
	}
}
