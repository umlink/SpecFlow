import { useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  GitBranch,
  LockKeyhole,
  Route,
  ShieldCheck,
} from 'lucide-react';
import { Brand } from '@/components/common/brand';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@/components/ui/input-group';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { loginSession, recoverSession, useSession } from '@/lib/auth/session';
import { paths, safeInternalPath } from '@/lib/paths';

const loginForm = z.object({
  identifier: z.string().trim().min(1, '请输入邮箱或用户名').max(255, '账号不能超过255个字符'),
  password: z.string().min(1, '请输入密码').max(128, '密码不能超过128个字符'),
});
type LoginValues = z.infer<typeof loginForm>;
function returnPath(value: unknown, next: string | null) {
  const explicit = safeInternalPath(next);
  if (explicit) return explicit;
  const state = z.object({ from: z.string() }).safeParse(value);
  if (!state.success) return paths.home;
  return /^\/organizations\/[0-9a-f-]+\/workbench(?:\?.*)?$/i.test(state.data.from)
    ? state.data.from
    : paths.home;
}

export function LoginPage() {
  const session = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [visible, setVisible] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const sending = useRef(false);
  const form = useForm<LoginValues>({
    resolver: zodResolver(loginForm),
    defaultValues: { identifier: '', password: '' },
  });
  const { errors, isSubmitting } = form.formState;
  const params = new URLSearchParams(location.search);
  const next = params.get('next');
  const resetDone = params.get('reset') === 'done';
  if (session.status === 'authenticated')
    return <Navigate to={returnPath(location.state, next)} replace />;
  async function submit(values: LoginValues) {
    if (sending.current) return;
    sending.current = true;
    try {
      await loginSession(values);
      await navigate(returnPath(location.state, next), { replace: true });
    } catch (error: unknown) {
      const message =
        error instanceof ApiError
          ? error.code === serverErrorCodes.AUTH_REQUIRED
            ? '账号或密码不正确，请检查后重试。'
            : error.code === serverErrorCodes.RATE_LIMITED
              ? '尝试次数较多，请稍后再试。'
              : error.message
          : '暂时无法登录，请稍后重试。';
      form.setError('root', { message });
    } finally {
      sending.current = false;
    }
  }
  async function recover() {
    setRecovering(true);
    try {
      await recoverSession();
    } catch {
      // The session snapshot retains the safe recovery error.
    } finally {
      setRecovering(false);
    }
  }
  return (
    <main className="login-page">
      <section className="login-story" aria-label="AIFlow 团队协作">
        <Link to={paths.home} className="w-fit" aria-label="AIFlow 首页">
          <Brand inverse />
        </Link>
        <div className="login-story-body">
          <span className="login-eyebrow">
            <span className="size-1.5 rounded-full bg-current" /> 为认真协作的团队而建
          </span>
          <h2>
            让想法有着落，
            <br />
            让工作向前走。
          </h2>
          <p>
            串联需求、任务与投入。
            <br />
            让团队对每一步，都有清晰的共识。
          </p>
          <div className="login-flow" aria-hidden="true">
            <div className="login-flow-row">
              <span className="login-flow-icon">
                <GitBranch />
              </span>
              <div>
                <strong>从一个清晰的需求开始</strong>
                <span>理清目标，让团队朝同一个方向</span>
              </div>
              <Check className="ml-auto size-4 opacity-50" />
            </div>
            <div className="login-flow-connector" />
            <div className="login-flow-row">
              <span className="login-flow-icon">
                <Route />
              </span>
              <div>
                <strong>把计划，变成下一步行动</strong>
                <span>跟进任务，及时看见进展与阻塞</span>
              </div>
              <Check className="ml-auto size-4 opacity-50" />
            </div>
            <div className="login-flow-connector" />
            <div className="login-flow-row">
              <span className="login-flow-icon">
                <ShieldCheck />
              </span>
              <div>
                <strong>留下每一次投入的价值</strong>
                <span>记录真实工作，回顾更有依据</span>
              </div>
              <Check className="ml-auto size-4 opacity-50" />
            </div>
          </div>
        </div>
        <p className="login-story-footer">
          清晰的工作，默契的团队。<span>AIFlow · 团队协作平台</span>
        </p>
      </section>
      <section className="login-form-side">
        <div className="login-mobile-brand">
          <Brand />
        </div>
        <div className="login-form-panel">
          <span className="text-xs font-medium tracking-[0.14em] text-muted-foreground">
            WELCOME BACK
          </span>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">欢迎回来</h1>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            登录 AIFlow，继续推进今天的重要工作。
          </p>
          <p className="mt-2 text-xs text-muted-foreground">
            还没有账号？
            <Link
              to={next ? `${paths.register}?next=${encodeURIComponent(next)}` : paths.register}
              className="underline underline-offset-4"
            >
              注册
            </Link>
            ；注册后需由组织管理员邀请才能加入工作空间。
          </p>
          {resetDone && (
            <Alert className="mt-6">
              <AlertTitle>密码已重置</AlertTitle>
              <AlertDescription>请用新密码登录；其它设备上的登录已退出。</AlertDescription>
            </Alert>
          )}
          {session.status === 'unavailable' && (
            <Alert className="mt-6">
              <LockKeyhole />
              <AlertTitle>暂时无法恢复会话</AlertTitle>
              <AlertDescription>
                {session.error?.message ?? '请检查连接后重试，或使用账号重新登录。'}
                <Button
                  variant="outline"
                  size="sm"
                  disabled={recovering}
                  onClick={() => {
                    void recover();
                  }}
                >
                  {recovering && <Spinner />}重试恢复
                </Button>
              </AlertDescription>
            </Alert>
          )}
          <form
            className="mt-9"
            noValidate
            onSubmit={(event) => {
              void form.handleSubmit(submit)(event);
            }}
          >
            <FieldGroup>
              <Field data-invalid={Boolean(errors.identifier)}>
                <FieldLabel htmlFor="identifier">邮箱或用户名</FieldLabel>
                <Input
                  id="identifier"
                  autoComplete="username"
                  placeholder="请输入邮箱或用户名"
                  aria-invalid={Boolean(errors.identifier)}
                  aria-describedby={errors.identifier ? 'identifier-error' : undefined}
                  {...form.register('identifier')}
                />
                <FieldError id="identifier-error">{errors.identifier?.message}</FieldError>
              </Field>
              <Field data-invalid={Boolean(errors.password)}>
                <div className="flex items-center justify-between gap-3">
                  <FieldLabel htmlFor="password">密码</FieldLabel>
                  <Dialog>
                    <DialogTrigger render={<Button variant="link" size="sm" type="button" />}>
                      忘记密码？
                    </DialogTrigger>
                    <DialogContent>
                      <DialogHeader>
                        <DialogTitle>找回你的账号</DialogTitle>
                        <DialogDescription>
                          请联系平台管理员核验账号归属。管理员会提供短时有效的恢复链接，设置新密码后需重新登录。组织管理员无法代为重置全局账号密码。
                        </DialogDescription>
                      </DialogHeader>
                    </DialogContent>
                  </Dialog>
                </div>
                <InputGroup>
                  <InputGroupInput
                    id="password"
                    type={visible ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="请输入密码"
                    aria-invalid={Boolean(errors.password)}
                    aria-describedby={errors.password ? 'password-error' : undefined}
                    {...form.register('password')}
                  />
                  <InputGroupAddon align="inline-end">
                    <InputGroupButton
                      type="button"
                      aria-label={visible ? '隐藏密码' : '显示密码'}
                      aria-pressed={visible}
                      onClick={() => setVisible(!visible)}
                    >
                      {visible ? <EyeOff /> : <Eye />}
                    </InputGroupButton>
                  </InputGroupAddon>
                </InputGroup>
                <FieldError id="password-error">{errors.password?.message}</FieldError>
              </Field>
              {errors.root && (
                <Alert variant="destructive">
                  <AlertTitle>登录未完成</AlertTitle>
                  <AlertDescription>{errors.root.message}</AlertDescription>
                </Alert>
              )}
              <Field>
                <Button
                  type="submit"
                  size="lg"
                  className="w-full"
                  disabled={isSubmitting || session.status === 'initializing'}
                >
                  {isSubmitting ? <Spinner /> : null}
                  {isSubmitting ? '正在登录…' : '登录'}
                  {!isSubmitting && <ArrowRight data-icon="inline-end" />}
                </Button>
              </Field>
            </FieldGroup>
          </form>
          <p className="mt-7 flex items-center justify-center gap-2 text-xs text-muted-foreground">
            <LockKeyhole className="size-3.5" aria-hidden="true" />
            你的工作内容，仅对有权限的成员可见
          </p>
        </div>
        <footer className="login-footer">
          加入组织需要管理员提供的有效邀请。<span>AIFlow，让协作自然发生。</span>
        </footer>
      </section>
    </main>
  );
}
