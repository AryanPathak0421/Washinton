import { Body, Controller, Get, Headers, HttpCode, Inject, Post } from '@nestjs/common'
import { z } from 'zod'
import { BeforePasswordChange, CurrentUser, Public, type Me } from '../common/access.js'
import { Valid } from '../common/http.js'
import { AuthService } from './auth.service.js'

export const newPassword = z.string().min(10, 'Use at least 10 characters.').max(200)
const login = z.object({ email: z.string().trim().min(1, 'Enter your email.').max(200), password: z.string().min(1, 'Enter your password.').max(200) })
const mfa = z.object({ challenge: z.string().min(1).max(200), code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code.') })
const change = z.object({ currentPassword: z.string().min(1).max(200), newPassword })
const device = (agent = '') => agent.slice(0, 200) || 'Unknown device'

@Controller('auth')
export class AuthController {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}
  @Public() @Post('login') @HttpCode(200)
  login(@Body(new Valid(login)) b: z.infer<typeof login>, @Headers('user-agent') agent?: string) { return this.auth.login(b.email, b.password, device(agent)) }
  @Public() @Post('mfa') @HttpCode(200)
  mfa(@Body(new Valid(mfa)) b: z.infer<typeof mfa>, @Headers('user-agent') agent?: string) { return this.auth.verifyMfa(b.challenge, b.code, device(agent)) }
  @BeforePasswordChange() @Get('me')
  me(@CurrentUser() me: Me) { return me }
  @BeforePasswordChange() @Post('change-password') @HttpCode(204)
  async change(@CurrentUser() me: Me, @Body(new Valid(change)) b: z.infer<typeof change>) { await this.auth.changePassword(me, b.currentPassword, b.newPassword) }
  @BeforePasswordChange() @Post('logout') @HttpCode(204)
  async logout(@CurrentUser() me: Me) { await this.auth.logout(me) }
}
