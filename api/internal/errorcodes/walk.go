package errorcodes

import (
	"fmt"
	"go/ast"
	"go/constant"
	"go/token"
	"go/types"
	"net/http"
	"strconv"
	"strings"

	"golang.org/x/tools/go/packages"
)

// codeArgs are the apierrors constructors that take a code: the index of the
// code argument, and the status the constructor answers with (0 when an
// argument decides it).
var codeArgs = map[string]struct {
	index  int
	status int
}{
	"NotFound":                      {0, http.StatusNotFound},
	"NotFoundf":                     {0, http.StatusNotFound},
	"NotFoundWithErrors":            {0, http.StatusNotFound},
	"Unauthorized":                  {0, http.StatusUnauthorized},
	"Forbidden":                     {0, http.StatusForbidden},
	"Conflict":                      {0, http.StatusConflict},
	"ConflictWithErrors":            {0, http.StatusConflict},
	"Validation":                    {0, http.StatusBadRequest},
	"ValidationWithDetails":         {0, http.StatusBadRequest},
	"UnprocessableEntity":           {0, http.StatusUnprocessableEntity},
	"UnprocessableEntityWithErrors": {0, http.StatusUnprocessableEntity},
	"UnprocessableEntityf":          {0, http.StatusUnprocessableEntity},
	"Internal":                      {0, http.StatusInternalServerError},
	"Unavailable":                   {0, http.StatusServiceUnavailable},
	"TooManyRequests":               {0, http.StatusTooManyRequests},
	"Wrap":                          {2, 0},
	"Wrapf":                         {2, 0},
	"NewProblem":                    {1, 0},
}

// kindStatus is the status of each apierrors.Kind, by constant name.
var kindStatus = map[string]int{
	"KindNotFound":        http.StatusNotFound,
	"KindUnauthorized":    http.StatusUnauthorized,
	"KindForbidden":       http.StatusForbidden,
	"KindConflict":        http.StatusConflict,
	"KindValidation":      http.StatusBadRequest,
	"KindUnprocessable":   http.StatusUnprocessableEntity,
	"KindInternal":        http.StatusInternalServerError,
	"KindUnavailable":     http.StatusServiceUnavailable,
	"KindTooManyRequests": http.StatusTooManyRequests,
}

// frameworkFiles build their code from the Kind of the failure they report
// or pass one through: those are the generic codes, listed by Catalog, and
// not a place a use case's code could be missed.
var frameworkFiles = []string{
	"pkg/apierrors/", "pkg/fiberapi/", "infrastructure/http/huma/error.go", "infrastructure/http/huma/schema_codes.go",
}

// helper is a function that builds a code from one of its parameters: the
// code is before + the argument + after. invalid := func(reason, message
// string) error { ... operation+"."+reason ... } has a before known only at
// run time; catalogue.Lock(..., notFound string) takes the whole code. A
// function can build several codes from one parameter, so each one is a
// helper of its own.
type helper struct {
	param         int
	before, after string
	beforeKnown   bool
	status        int
	retry         *retry
	// outerObj/outerParam: a closure whose operation is a parameter of the
	// enclosing function; the closure's callers name the reason, the
	// function's callers the operation.
	outerObj   types.Object
	outerParam int
	// kindParam: the parameter that carries the constructor (kind func(code,
	// message string) *apierrors.Error) the closure builds its error with; the
	// status is the one of the constructor each caller hands over.
	kindParam int
	hasKind   bool
}

// helperDecl is where a helper was found, to tell the ones no call reaches.
type helperDecl struct {
	at   string
	obj  types.Object
	h    helper
	expr string
}

// builder is the state of one reading.
type builder struct {
	inv         *Inventory
	helpers     map[types.Object][]helper
	fieldConsts map[*types.Var][]string
	// kindParam is the parameter that holds the constructor of the function
	// value being read, while it is read.
	kindParam   *int
	helperCalls map[types.Object]int
	helperDecls []helperDecl
}

func (b *builder) emit(h helper, arg, at string) {
	inv := b.inv
	switch code := h.before + arg + h.after; {
	case h.beforeKnown && codePattern.MatchString(code):
		inv.addFull(code, h.status, at)
		inv.addRetry(code, h.retry)
	case !h.beforeKnown && reasonPattern.MatchString(code):
		if h.outerObj == nil {
			inv.addUnresolved(at, "operation-at-runtime", "helper builds <operation>"+code+" with an operation known only at run time")
		}
	case h.beforeKnown:
		inv.addGeneric(code, h.status, at)
	default:
		inv.addUnresolved(at, "unevaluable", "helper argument does not complete an Object.Reason code: "+strconv.Quote(code))
	}
}

func (b *builder) walk(pkg *packages.Package, file *ast.File, pass int) {
	inv := b.inv
	info := pkg.TypesInfo
	var stack []ast.Node
	ast.Inspect(file, func(n ast.Node) bool {
		if n == nil {
			stack = stack[:len(stack)-1]
			return true
		}
		stack = append(stack, n)
		at := func() string { return site(pkg, n.Pos()) }

		switch n := n.(type) {
		case *ast.KeyValueExpr:
			// A code named in a literal is one a use case answers from a
			// field: WrongStateCode: "ArchiveAddon.NotPublished". A map entry
			// keyed "code" is not: it is the value of an error detail, which
			// repeats a code the refusal names elsewhere.
			if pass == 0 && !isCodeKey(n.Key) {
				if v, ok := stringConst(info, n.Value); ok && codePattern.MatchString(v) {
					inv.addFull(v, 0, at())
				}
			}
		case *ast.CompositeLit:
			// &apierrors.Error{Kind: ..., Code: ...}
			if pass != 0 || !isAPIErrorsType(info.TypeOf(n), "Error") {
				return true
			}
			status := 0
			var code ast.Expr
			for _, elt := range n.Elts {
				kv, ok := elt.(*ast.KeyValueExpr)
				if !ok {
					continue
				}
				switch key, _ := kv.Key.(*ast.Ident); {
				case key == nil:
				case key.Name == "Kind":
					status = kindOf(info, kv.Value)
				case key.Name == "Code":
					code = kv.Value
				}
			}
			if code != nil {
				b.record(info, code, status, at(), stack)
			}
		case *ast.CallExpr:
			fn := calledFunc(info, n.Fun)
			if fn == nil {
				return true
			}
			if pass > 0 {
				b.followHelperCall(info, n, fn, stack, pass, at())
				return true
			}
			pkgPath := ""
			if fn.Pkg() != nil {
				pkgPath = fn.Pkg().Path()
			}
			switch {
			case fn.Pkg() == nil && takesCode(fn):
				// A constructor handed over as a value:
				// rename(kaitenerrors.Conflict, "BoundaryPending").
				b.kindParam = nil
				if id, ok := ast.Unparen(n.Fun).(*ast.Ident); ok {
					if k, _, p := paramOperand(info, []ast.Expr{id}, stack); k >= 0 {
						b.kindParam = &p
					}
				}
				b.record(info, n.Args[0], 0, at(), stack)
				b.kindParam = nil
			case pkgPath == apierrorsPkg:
				spec, ok := codeArgs[fn.Name()]
				if !ok || spec.index >= len(n.Args) {
					return true
				}
				status := spec.status
				switch fn.Name() {
				case "Wrap", "Wrapf":
					status = kindOf(info, n.Args[1])
				case "NewProblem":
					if v, ok := intConst(info, n.Args[0]); ok {
						status = v
					}
				}
				b.record(info, n.Args[spec.index], status, at(), stack)
			case pkgPath == sessionsPkg && fn.Name() == "Rename" && len(n.Args) == 3:
				froms, ok1 := evalStrings(info, n.Args[1], stack, b.fieldConsts)
				tos, ok2 := evalStrings(info, n.Args[2], stack, b.fieldConsts)
				if !ok1 || !ok2 {
					inv.addUnresolved(at(), "unevaluable", "sessions.Rename with a non-constant prefix: "+types.ExprString(n.Args[1])+" -> "+types.ExprString(n.Args[2]))
					return true
				}
				for _, from := range froms {
					for _, to := range tos {
						if inv.renames[from] == nil {
							inv.renames[from] = map[string]bool{}
						}
						inv.renames[from][to] = true
						inv.renameSites = append(inv.renameSites, rename{from, to, at()})
					}
				}
			case pkgPath == kaitenHuma && fn.Name() == "SchemaCodes" && len(n.Args) == 1:
				if lit, ok := n.Args[0].(*ast.CompositeLit); ok {
					for _, elt := range lit.Elts {
						if kv, ok := elt.(*ast.KeyValueExpr); ok {
							b.record(info, kv.Value, http.StatusUnprocessableEntity, at(), stack)
						}
					}
				}
			}
		}
		return true
	})
}

// followHelperCall reads a call to a function that builds a code from one of
// its parameters (passes 1 and 2): the argument completes the code, or is
// itself a parameter of the caller, which makes the caller a helper too.
func (b *builder) followHelperCall(info *types.Info, call *ast.CallExpr, fn *types.Func, stack []ast.Node, pass int, at string) {
	inv := b.inv
	var hs []helper
	for _, object := range helperTargets(b.helpers, calledObject(info, call.Fun)) {
		hs = append(hs, b.helpers[object]...)
		if pass == 2 {
			b.helperCalls[object]++
		}
	}
	for _, h := range hs {
		if h.param >= len(call.Args) {
			continue
		}
		if h.hasKind && h.kindParam < len(call.Args) {
			if st := ctorStatus(info, call.Args[h.kindParam]); st != 0 {
				h.status = st
			}
		}
		arg := call.Args[h.param]
		if vals, ok := evalStrings(info, arg, stack, b.fieldConsts); ok {
			for _, v := range vals {
				if pass == 1 && h.outerObj != nil && !h.beforeKnown && reasonPattern.MatchString(h.before+v+h.after) {
					b.addHelper(h.outerObj, helper{param: h.outerParam, after: h.before + v + h.after, beforeKnown: true, status: h.status, retry: h.retry})
				}
				if pass == 2 {
					b.emit(h, v, at)
				}
			}
			continue
		}
		// The argument completes the code further: before + arg + after.
		operands := concatOperands(arg)
		k, object, p := paramOperand(info, operands, stack)
		if k < 0 {
			if pass == 2 {
				inv.addUnresolved(at, "unevaluable", "argument of helper "+fn.Name()+" is not a constant nor a parameter of the caller: "+types.ExprString(arg))
			}
			continue
		}
		outer, ok := concatParts(info, operands, k)
		if !ok {
			continue
		}
		if outer.beforeKnown {
			outer.before = h.before + outer.before
		}
		outer.beforeKnown = outer.beforeKnown && h.beforeKnown
		outer.after += h.after
		outer.param, outer.status, outer.retry = p, h.status, h.retry
		b.addHelper(object, outer)
	}
}

// record reads one code expression: a constant, an operation known only at
// run time followed by a constant ".Reason", or a helper's parameter.
func (b *builder) record(info *types.Info, expr ast.Expr, status int, at string, stack []ast.Node) {
	inv := b.inv
	ret := retryOf(info, stack)
	save := func(v string) {
		if codePattern.MatchString(v) {
			inv.addFull(v, status, at)
			inv.addRetry(v, ret)
		} else {
			inv.addGeneric(v, status, at)
		}
	}
	if v, ok := stringConst(info, expr); ok {
		save(v)
		return
	}
	if vals, ok := evalStrings(info, expr, stack, b.fieldConsts); ok {
		for _, v := range vals {
			save(v)
		}
		return
	}
	operands := concatOperands(expr)
	partial := false
	// An operation known only at run time, then a constant reason.
	if v, ok := stringConst(info, operands[len(operands)-1]); ok && reasonPattern.MatchString(v) {
		partial = true
	}
	// A part of the code is a parameter of the enclosing function: its
	// callers name it.
	if k, object, p := paramOperand(info, operands, stack); k >= 0 {
		if h, ok := concatParts(info, operands, k); ok {
			h.param, h.status, h.retry = p, status, ret
			if b.kindParam != nil {
				h.kindParam, h.hasKind = *b.kindParam, true
			}
			if !h.beforeKnown {
				if k2, outer, p2 := paramOperand(info, operands[:k], stack); k2 >= 0 {
					h.outerObj, h.outerParam = outer, p2
				}
			}
			b.addHelper(object, h)
			b.helperDecls = append(b.helperDecls, helperDecl{at, object, h, types.ExprString(expr)})
			return
		}
	}
	if partial {
		inv.addUnresolved(at, "operation-at-runtime", "an operation known only at run time followed by a constant reason: "+types.ExprString(expr))
		return
	}
	inv.addUnresolved(at, "unevaluable", "code expression cannot be evaluated statically: "+types.ExprString(expr))
}

// reportOrphanHelpers reports the helpers no call reached.
func (b *builder) reportOrphanHelpers() {
	seen := map[types.Object]bool{}
	for _, d := range b.helperDecls {
		if seen[d.obj] {
			continue
		}
		seen[d.obj] = true
		if b.helperCalls[d.obj] == 0 {
			b.inv.addUnresolved(d.at, "helper-without-caller",
				fmt.Sprintf("%s builds a code from its parameter %d (%s) and no call to it was resolved", d.obj.Name(), d.h.param, d.expr))
		}
	}
}

func helperCount(m map[types.Object][]helper) int {
	n := 0
	for _, hs := range m {
		n += len(hs)
	}
	return n
}

// addHelper adds h to obj's helpers unless one with the same shape is there.
func (b *builder) addHelper(obj types.Object, h helper) {
	key := func(h helper) string {
		r := ""
		if h.retry != nil {
			r = fmt.Sprint(*h.retry)
		}
		return fmt.Sprint(h.param, "|", h.before, "|", h.after, "|", h.beforeKnown, "|", h.status, "|", r)
	}
	for _, x := range b.helpers[obj] {
		if key(x) == key(h) {
			return
		}
	}
	b.helpers[obj] = append(b.helpers[obj], h)
}

// helperTargets are the objects whose helpers a call to object reaches: the
// object itself, or, for an interface method, the concrete methods of the same
// name whose receiver implements the interface.
func helperTargets(helpers map[types.Object][]helper, object types.Object) []types.Object {
	if object == nil {
		return nil
	}
	if _, ok := helpers[object]; ok {
		return []types.Object{object}
	}
	fn, ok := object.(*types.Func)
	if !ok {
		return nil
	}
	sig, ok := fn.Type().(*types.Signature)
	if !ok || sig.Recv() == nil || !types.IsInterface(sig.Recv().Type()) {
		return nil
	}
	iface, _ := sig.Recv().Type().Underlying().(*types.Interface)
	var out []types.Object
	for candidate := range helpers {
		cf, ok := candidate.(*types.Func)
		if !ok || cf.Name() != fn.Name() {
			continue
		}
		csig, ok := cf.Type().(*types.Signature)
		if !ok || csig.Recv() == nil || types.IsInterface(csig.Recv().Type()) {
			continue
		}
		if types.Implements(csig.Recv().Type(), iface) {
			out = append(out, candidate)
		}
	}
	return out
}

// isCodeKey tells whether a key of a literal is the string "code".
func isCodeKey(key ast.Expr) bool {
	lit, ok := key.(*ast.BasicLit)
	return ok && lit.Kind == token.STRING && lit.Value == `"code"`
}

// paramOperand is the last of operands that is a parameter of a function
// enclosing them: its index (-1 if none), the function's object and the
// parameter's index.
func paramOperand(info *types.Info, operands []ast.Expr, stack []ast.Node) (int, types.Object, int) {
	for k := len(operands) - 1; k >= 0; k-- {
		ident, ok := ast.Unparen(operands[k]).(*ast.Ident)
		if !ok {
			continue
		}
		param, ok := info.Uses[ident].(*types.Var)
		if !ok {
			continue
		}
		for i := len(stack) - 1; i >= 0; i-- {
			object, signature := enclosingFunc(info, stack, i)
			if object == nil || signature == nil {
				continue
			}
			for p := range signature.Params().Len() {
				if signature.Params().At(p) == param {
					return k, object, p
				}
			}
		}
		return -1, nil, 0
	}
	return -1, nil, 0
}

// concatParts folds the operands around operands[k] into a helper's before
// and after. after must be constant; before is either constant, or the
// constants that follow the last operand known only at run time.
func concatParts(info *types.Info, operands []ast.Expr, k int) (helper, bool) {
	h := helper{beforeKnown: true}
	for _, operand := range operands[k+1:] {
		v, ok := stringConst(info, operand)
		if !ok {
			return h, false
		}
		h.after += v
	}
	for _, operand := range operands[:k] {
		v, ok := stringConst(info, operand)
		if !ok {
			h.before, h.beforeKnown = "", false
			continue
		}
		h.before += v
	}
	return h, true
}

// enclosingFunc is the function stack[i] declares, if it is one: its object
// (the *types.Func of a declaration, the variable a literal is assigned to)
// and its signature.
func enclosingFunc(info *types.Info, stack []ast.Node, i int) (types.Object, *types.Signature) {
	switch fn := stack[i].(type) {
	case *ast.FuncDecl:
		object := info.Defs[fn.Name]
		if object == nil {
			return nil, nil
		}
		signature, _ := object.Type().(*types.Signature)
		return object, signature
	case *ast.FuncLit:
		signature, _ := info.TypeOf(fn).(*types.Signature)
		if i == 0 {
			return nil, signature
		}
		switch parent := stack[i-1].(type) {
		case *ast.AssignStmt:
			for j, rhs := range parent.Rhs {
				if rhs == fn && j < len(parent.Lhs) {
					if ident, ok := parent.Lhs[j].(*ast.Ident); ok {
						if object := info.ObjectOf(ident); object != nil {
							return object, signature
						}
					}
				}
			}
		case *ast.ValueSpec:
			for j, value := range parent.Values {
				if value == fn && j < len(parent.Names) {
					return info.Defs[parent.Names[j]], signature
				}
			}
		}
		return nil, signature
	}
	return nil, nil
}

func concatOperands(expr ast.Expr) []ast.Expr {
	if e, ok := ast.Unparen(expr).(*ast.BinaryExpr); ok && e.Op == token.ADD {
		return append(concatOperands(e.X), concatOperands(e.Y)...)
	}
	return []ast.Expr{expr}
}

// stringConst is expr's constant string value.
func stringConst(info *types.Info, expr ast.Expr) (string, bool) {
	tv, ok := info.Types[expr]
	if !ok || tv.Value == nil || tv.Value.Kind() != constant.String {
		return "", false
	}
	return constant.StringVal(tv.Value), true
}

func intConst(info *types.Info, expr ast.Expr) (int, bool) {
	tv, ok := info.Types[expr]
	if !ok || tv.Value == nil || tv.Value.Kind() != constant.Int {
		return 0, false
	}
	v, ok := constant.Int64Val(tv.Value)
	return int(v), ok
}

// kindOf is the status of an apierrors.Kind constant, 0 when the kind is a
// variable.
func kindOf(info *types.Info, expr ast.Expr) int {
	var ident *ast.Ident
	switch e := ast.Unparen(expr).(type) {
	case *ast.Ident:
		ident = e
	case *ast.SelectorExpr:
		ident = e.Sel
	default:
		return 0
	}
	if c, ok := info.Uses[ident].(*types.Const); ok && c.Pkg() != nil && c.Pkg().Path() == apierrorsPkg {
		return kindStatus[c.Name()]
	}
	return 0
}

// ctorStatus is the status of an apierrors constructor handed over as a value
// (kaitenerrors.Conflict), 0 when expr is not one.
func ctorStatus(info *types.Info, expr ast.Expr) int {
	var id *ast.Ident
	switch e := ast.Unparen(expr).(type) {
	case *ast.Ident:
		id = e
	case *ast.SelectorExpr:
		id = e.Sel
	default:
		return 0
	}
	if fn, ok := info.Uses[id].(*types.Func); ok && fn.Pkg() != nil && fn.Pkg().Path() == apierrorsPkg {
		return codeArgs[fn.Name()].status
	}
	return 0
}

func calledObject(info *types.Info, fun ast.Expr) types.Object {
	switch f := ast.Unparen(fun).(type) {
	case *ast.Ident:
		return info.Uses[f]
	case *ast.SelectorExpr:
		return info.Uses[f.Sel]
	case *ast.IndexExpr:
		return calledObject(info, f.X)
	}
	return nil
}

// calledFunc is the function or method fun names; for a variable holding a
// function it is a placeholder with that variable's name and no package.
func calledFunc(info *types.Info, fun ast.Expr) *types.Func {
	switch object := calledObject(info, fun).(type) {
	case *types.Func:
		return object
	case *types.Var:
		if signature, ok := object.Type().(*types.Signature); ok {
			return types.NewFunc(token.NoPos, nil, object.Name(), signature)
		}
	}
	return nil
}

// takesCode tells whether a function value has an apierrors constructor's
// shape: a string first, an *apierrors.Error back.
func takesCode(fn *types.Func) bool {
	signature, ok := fn.Type().(*types.Signature)
	if !ok || signature.Params().Len() == 0 || signature.Results().Len() != 1 {
		return false
	}
	first, ok := signature.Params().At(0).Type().(*types.Basic)
	return ok && first.Kind() == types.String && isAPIErrorsType(signature.Results().At(0).Type(), "Error")
}

func isAPIErrorsType(t types.Type, name string) bool {
	if p, ok := t.(*types.Pointer); ok {
		t = p.Elem()
	}
	named, ok := t.(*types.Named)
	return ok && named.Obj().Pkg() != nil && named.Obj().Pkg().Path() == apierrorsPkg && named.Obj().Name() == name
}

// isFramework tells whether a site is one of frameworkFiles.
func isFramework(at string) bool {
	for _, f := range frameworkFiles {
		if strings.Contains(at, f) {
			return true
		}
	}
	return false
}
