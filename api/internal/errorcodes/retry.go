package errorcodes

import (
	"go/ast"
	"go/constant"
	"go/types"
	"math"
	"time"
)

// retry is the Retry-After a refusal carries: a literal duration, in whole
// seconds rounded up as the header carries it, or one computed at run time.
type retry struct {
	seconds int
	literal bool
}

// retryOf reads the Retry-After the constructor at the top of stack carries:
// TooManyRequests' third argument, a trailing .WithRetryAfter(d), or a
// RetryAfter: field of an apierrors.Error literal.
func retryOf(info *types.Info, stack []ast.Node) *retry {
	if len(stack) == 0 {
		return nil
	}
	switch n := stack[len(stack)-1].(type) {
	case *ast.CompositeLit:
		for _, node := range stack {
			// TooManyRequests' own literal: its call sites carry the duration.
			if fd, ok := node.(*ast.FuncDecl); ok && fd.Name.Name == "TooManyRequests" {
				return nil
			}
		}
		for _, elt := range n.Elts {
			if kv, ok := elt.(*ast.KeyValueExpr); ok {
				if key, _ := kv.Key.(*ast.Ident); key != nil && key.Name == "RetryAfter" {
					return durationOf(info, kv.Value, false)
				}
			}
		}
	case *ast.CallExpr:
		if fn := calledFunc(info, n.Fun); fn != nil && fn.Pkg() != nil && fn.Pkg().Path() == apierrorsPkg && fn.Name() == "TooManyRequests" && len(n.Args) == 3 {
			return durationOf(info, n.Args[2], true)
		}
		if len(stack) >= 3 {
			sel, ok1 := stack[len(stack)-2].(*ast.SelectorExpr)
			call, ok2 := stack[len(stack)-3].(*ast.CallExpr)
			if ok1 && ok2 && sel.X == ast.Expr(n) && sel.Sel.Name == "WithRetryAfter" && call.Fun == ast.Expr(sel) && len(call.Args) == 1 {
				return durationOf(info, call.Args[0], false)
			}
		}
	}
	return nil
}

// durationOf is the Retry-After a duration expression gives. floor is
// TooManyRequests' rule: at least one second.
func durationOf(info *types.Info, expr ast.Expr, floor bool) *retry {
	if tv, ok := info.Types[expr]; ok && tv.Value != nil && tv.Value.Kind() == constant.Int {
		if ns, ok := constant.Int64Val(tv.Value); ok {
			seconds := int(math.Ceil(float64(ns) / float64(time.Second)))
			if floor {
				seconds = max(seconds, 1)
			}
			return &retry{seconds: seconds, literal: true}
		}
	}
	return &retry{}
}
