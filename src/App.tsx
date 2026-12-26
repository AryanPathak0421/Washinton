import { useEffect, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { FeedbackProvider } from '@/components/ui/overlay'
import { AppLayout } from '@/layouts/AppLayout'
import { Account } from '@/pages/Account'
import { CustomerInvoice, CustomerQuotation } from '@/pages/Customer'
import { Login } from '@/pages/Login'
import { NewPassword, ServerError } from '@/pages/Gate'
import { NotFound } from '@/pages/NotFound'
import { ALL_ITEMS } from '@/routes/navigation'
import { keepFresh, sessionStore, useSession } from '@/services/session'
import { Spinner } from '@/components/ui/primitives'

/** Nothing opens before the person is signed in and the data is here. */
function Gate({ children }: { children: ReactNode }) {
  const { status, error } = useSession(), { pathname, search } = useLocation()
  if (status === 'signed-out') return <Navigate to="/login" replace state={{ from: pathname + search }} />
  if (status === 'change-password') return <NewPassword />
  if (status === 'error') return <ServerError message={error} />
  return status === 'ready' ? children : <div className="grid min-h-dvh place-items-center"><Spinner /></div>
}

export function App() {
  useEffect(() => { void sessionStore.enter(); return keepFresh() }, [])
  return (
    <BrowserRouter>
      <FeedbackProvider>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/q/:token" element={<CustomerQuotation />} />
          <Route path="/i/:token" element={<CustomerInvoice />} />
          <Route element={<Gate><AppLayout /></Gate>}>
            {ALL_ITEMS.map(({ path, element: Screen }) => <Route key={path} path={path} element={<Screen key={path} />} />)}
            <Route path="/account" element={<Account />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </FeedbackProvider>
    </BrowserRouter>
  )
}
