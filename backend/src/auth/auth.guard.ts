import { ForbiddenException, Inject, Injectable, UnauthorizedException, type CanActivate, type ExecutionContext } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { BEFORE_PASSWORD_CHANGE, CUSTOMER, NEEDS, PUBLIC, can, type PermissionAction, type PermissionModule } from '../common/access.js'
import { CustomerAuthService } from '../customer/auth.js'
import { AuthService } from './auth.service.js'

/** Applies to every route: sign-in is needed unless a route is marked @Public(). */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector: Reflector, @Inject(AuthService) private readonly auth: AuthService, @Inject(CustomerAuthService) private readonly customers: CustomerAuthService) {}
  async canActivate(ctx: ExecutionContext) {
    const flag = <T>(key: string) => this.reflector.getAllAndOverride<T | undefined>(key, [ctx.getHandler(), ctx.getClass()])
    if (flag(PUBLIC)) return true
    const req = ctx.switchToHttp().getRequest(), token = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '')?.[1]
    if (flag(CUSTOMER)) {
      req.customer = token && (await this.customers.authenticate(token))
      if (!req.customer) throw new UnauthorizedException('Sign in to continue.')
      return true
    }
    const me = token && (await this.auth.authenticate(token))
    if (!me) throw new UnauthorizedException('Sign in to continue.')
    if (me.mustChangePassword && !flag(BEFORE_PASSWORD_CHANGE)) throw new ForbiddenException('Change your temporary password first.')
    const needs = flag<[PermissionModule, PermissionAction]>(NEEDS)
    if (needs && !can(me, ...needs)) throw new ForbiddenException('You do not have permission for this.')
    req.me = me
    return true
  }
}
