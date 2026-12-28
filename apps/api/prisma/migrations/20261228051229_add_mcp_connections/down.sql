-- Undoes add_mcp_connections by hand. Every connected app and service credential is lost; no vehicle
-- record is touched.
DROP TABLE "mcp_auth_codes";
DROP TABLE "mcp_connections";
DROP TABLE "mcp_clients";
