// The documentation of the Kaiten MCP server, a section of its own: how to sign
// in or get a token, run the server and connect each client. The MCP server
// page links to it whether or not this deployment hosts the server.
export const MCP_DOCS_URL = 'https://docs.kaiten.sh/docs/mcp-server';

// What a client sends on every request to a hosted MCP server: a service
// account token, which the server forwards to the API as it is. Shown as code,
// so it is not a translation.
export const MCP_AUTH_HEADER = 'Authorization: Bearer ksh_…';
