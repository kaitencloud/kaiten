package updatelicenseentitlementnotes

import "github.com/kaitencloud/kaiten/api/pkg/scope"

// RequiredScope is the scope a caller must hold to reach this operation. It is
// declared here rather than at the registrar call so that the transport which
// publishes it and the facade which enforces it name one value, and cannot drift
// apart the way an argument written twice can.
//
// A note is part of the licence it is written on, and written with it.
var RequiredScope = scope.Write(scope.Licenses)
