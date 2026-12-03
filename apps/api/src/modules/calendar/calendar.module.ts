import { Module } from "@nestjs/common";

import { DocumentsModule } from "@/modules/documents/documents.module";
import { ExpensesModule } from "@/modules/expenses/expenses.module";
import { MaintenanceModule } from "@/modules/maintenance/maintenance.module";
import { NotificationsModule } from "@/modules/notifications/notifications.module";
import { TripsModule } from "@/modules/trips/trips.module";

import { CalendarController } from "./calendar.controller";
import { CalendarService } from "./calendar.service";

@Module({
  imports: [DocumentsModule, MaintenanceModule, ExpensesModule, TripsModule, NotificationsModule],
  controllers: [CalendarController],
  providers: [CalendarService],
})
export class CalendarModule {}
