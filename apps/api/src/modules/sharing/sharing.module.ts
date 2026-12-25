import { Module } from "@nestjs/common";

import { UsersModule } from "@/modules/users/users.module";
import { VehiclesModule } from "@/modules/vehicles/vehicles.module";

import { InvitationsService } from "./invitations.service";
import { MembersService } from "./members.service";
import { VehicleInvitationsController } from "./vehicle-invitations.controller";
import { VehicleMembersController } from "./vehicle-members.controller";

@Module({
  imports: [VehiclesModule, UsersModule],
  controllers: [VehicleMembersController, VehicleInvitationsController],
  providers: [MembersService, InvitationsService],
})
export class SharingModule {}
