package server

import (
	"crypto/sha256"
	"crypto/subtle"

	"github.com/gofiber/fiber/v3"
)

const daprCallbackHeader = "dapr-api-token"

func requireDaprCallbackToken(token string) fiber.Handler {
	want := sha256.Sum256([]byte(token))
	return func(c fiber.Ctx) error {
		values := c.Request().Header.PeekAll(daprCallbackHeader)
		if len(values) != 1 {
			return c.SendStatus(fiber.StatusUnauthorized)
		}
		got := sha256.Sum256(values[0])
		if subtle.ConstantTimeCompare(want[:], got[:]) != 1 {
			return c.SendStatus(fiber.StatusUnauthorized)
		}
		return c.Next()
	}
}
