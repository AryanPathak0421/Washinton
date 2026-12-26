import { Controller, Get, Inject, Module, ServiceUnavailableException } from '@nestjs/common'
import { APP_FILTER, APP_GUARD, NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { AuthController } from './auth/auth.controller.js'
import { AuthGuard } from './auth/auth.guard.js'
import { AuthService } from './auth/auth.service.js'
import { checkAppKey } from './auth/crypto.js'
import { Public } from './common/access.js'
import { CustomerAppController, CustomerAppService } from './customer/app.js'
import { CustomerAuthController, CustomerAuthService } from './customer/auth.js'
import { LinksController, LinksService } from './customer/links.js'
import { ErrorFilter } from './common/http.js'
import { Db } from './db/db.js'
import { CashController, CashService } from './finance/cash.js'
import { CreditsController, CreditsService } from './finance/credits.js'
import { InvoicesController, InvoicesService } from './finance/invoices.js'
import { OnlineController, OnlineService } from './finance/online.js'
import { ExportsController } from './insight/exports.js'
import { BackupsController, Jobs } from './insight/jobs.js'
import { NotificationsController, NotificationsService } from './insight/notifications.js'
import { Outbox } from './insight/outbox.js'
import { PanelController, PanelService } from './insight/panel.js'
import { ReportsController, ReportsService } from './insight/reports.js'
import { WorkController, WorkService } from './insight/work.js'
import { DeliveriesController, DeliveriesService } from './logistics/deliveries.js'
import { TransfersController, TransfersService } from './logistics/transfers.js'
import { BannersController, BannersService } from './org/banners.js'
import { CompanyController, CompanyService } from './org/company.js'
import { EmployeesController, EmployeesService } from './org/employees.js'
import { PlacesController, PlacesService } from './org/places.js'
import { BatchesController, BatchesService } from './production/batches.js'
import { FloorController, FloorService } from './production/floor.js'
import { MachinesController, MachinesService } from './production/machines.js'
import { CustomersController, CustomersService } from './sales/customers.js'
import { ComplaintsController, ComplaintsService } from './sales/complaints.js'
import { EnquiriesController, EnquiriesService } from './sales/enquiries.js'
import { InspectionController, InspectionService } from './sales/inspection.js'
import { OrdersController, OrdersService } from './sales/orders.js'
import { PickupsController, PickupsService } from './sales/pickups.js'
import { QuotationsController, QuotationsService } from './sales/quotations.js'
import { InventoryController, InventoryService } from './stock/inventory.js'
import { PurchasingController, PurchasingService } from './stock/purchasing.js'

@Controller('health')
class HealthController {
  constructor(@Inject(Db) private readonly db: Db) {}
  @Public() @Get()
  async health() {
    try { await this.db.one('SELECT 1') } catch { throw new ServiceUnavailableException('The database is not reachable.') }
    return { status: 'ok' }
  }
}

@Module({
  controllers: [HealthController, CustomerAuthController, CustomerAppController, LinksController, OnlineController, BackupsController, AuthController, PlacesController, EmployeesController, CompanyController, BannersController, CustomersController, EnquiriesController, ComplaintsController, PickupsController, OrdersController, InspectionController, QuotationsController, MachinesController, FloorController, BatchesController, TransfersController, DeliveriesController, InvoicesController, CreditsController, CashController, InventoryController, PurchasingController, NotificationsController, WorkController, ReportsController, ExportsController, PanelController],
  providers: [{ provide: Db, useFactory: () => new Db() }, AuthService, CustomerAuthService, CustomerAppService, LinksService, OnlineService, Jobs, PlacesService, EmployeesService, CompanyService, BannersService, CustomersService, EnquiriesService, ComplaintsService, OrdersService, PickupsService, InspectionService, QuotationsService, MachinesService, FloorService, BatchesService, TransfersService, DeliveriesService, InvoicesService, CreditsService, CashService, InventoryService, PurchasingService, NotificationsService, Outbox, WorkService, ReportsService, PanelService, { provide: APP_GUARD, useClass: AuthGuard }, { provide: APP_FILTER, useClass: ErrorFilter }],
})
class AppModule {}

export async function createApp(quiet = false) {
  checkAppKey()
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true, ...(quiet && { logger: ['error'] }) })
  app.disable('x-powered-by')
  // Behind a proxy, the visitor's address is in a header. Only the number of proxies we run ourselves is trusted.
  if (Number(process.env.TRUST_PROXY)) app.set('trust proxy', Number(process.env.TRUST_PROXY))
  app.useBodyParser('raw', { type: 'image/*', limit: '8mb' })
  app.setGlobalPrefix('api')
  app.enableCors({ origin: (process.env.CORS_ORIGINS ?? '').split(',').map((v) => v.trim()).filter(Boolean) })
  app.enableShutdownHooks()
  return app
}
