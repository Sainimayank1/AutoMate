import { Injectable, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaPg } from "@prisma/adapter-pg";

import { currentRequest } from "@/common/current-request";
import { currentActorId, guestScope } from "@/common/vehicle-scope";
import type { Env } from "@/config/env.validation";
import { PrismaClient } from "@/generated/prisma/client";

import { scopedArgs } from "./vehicle-scope.extension";

/**
 * The only Prisma client in the app. Inject it into services (never controllers);
 * never call `new PrismaClient()` elsewhere.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor(config: ConfigService<Env, true>) {
    // The performance dashboard counts each request's queries, to point out N+1 patterns.
    const countQueries = Boolean(config.get("PERF_DASHBOARD_USER", { infer: true }));
    super({
      adapter: new PrismaPg({ connectionString: config.get("DATABASE_URL", { infer: true }) }),
      ...(countQueries && { log: [{ emit: "event" as const, level: "query" as const }] }),
    });
    if (countQueries) {
      (this as PrismaClient<"query">).$on("query", () =>
        currentRequest.getStore()?.ept?.trackQuery(),
      );
    }
    // The extended client keeps this class's methods, so it takes the instance's place.
    return this.$extends({
      query: {
        $allModels: {
          $allOperations: ({ model, operation, args, query }) =>
            query(
              scopedArgs(model, operation, args, currentActorId(), guestScope()) as typeof args,
            ),
        },
      },
    }) as unknown as this;
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
