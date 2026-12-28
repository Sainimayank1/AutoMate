import type { McpScope } from "@automate/shared";
import {
  Client,
  type ClientOptions,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import type { Env } from "@/config/env.validation";

import { toAuthInfo } from "../auth/mcp-identity";
import { MCP_SERVER_VERSION, mcpUrls } from "../mcp.constants";
import { McpServerFactory } from "../server/mcp-server.factory";

const CLIENT_NAME = "automate-internal";

/**
 * MCP for AutoMate's own future assistant (docs/mcp/internal-ai-integration.md): a standard SDK
 * client whose requests go straight to our handler, with no network and no token. It meets the same
 * tools, scopes, vehicle roles and delete confirmation as an outside app. It can only reach this
 * server, and works with MCP_ENABLED off, which is about outside apps.
 */
@Injectable()
export class McpClientService {
  private readonly url: URL;

  constructor(
    config: ConfigService<Env, true>,
    private readonly server: McpServerFactory,
  ) {
    this.url = new URL(mcpUrls(config).resource);
  }

  /** `userId` must be the signed-in user of the request being served. Close the client when done. */
  async connect(
    userId: string,
    scopes: McpScope[],
    options: Pick<ClientOptions, "capabilities"> = {},
  ): Promise<Client> {
    const identity = { userId, connectionId: "internal", clientName: CLIENT_NAME, scopes };
    const authInfo = toAuthInfo(identity, "");
    const client = new Client(
      { name: CLIENT_NAME, version: MCP_SERVER_VERSION },
      { ...options, versionNegotiation: { mode: "auto" } },
    );
    await client.connect(
      new StreamableHTTPClientTransport(this.url, {
        fetch: (url, init) => this.server.handler.fetch(new Request(url, init), { authInfo }),
      }),
    );
    return client;
  }
}
