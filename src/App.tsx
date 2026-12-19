import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { FeedbackProvider } from '@/components/ui/overlay'
import { AppLayout } from '@/layouts/AppLayout'
import { Account } from '@/pages/Account'
import { Login } from '@/pages/Login'
import { NotFound } from '@/pages/NotFound'
import { ALL_ITEMS } from '@/routes/navigation'

export function App() {
  return (
    <BrowserRouter>
      <FeedbackProvider>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route element={<AppLayout />}>
            {ALL_ITEMS.map(({ path, element: Screen }) => <Route key={path} path={path} element={<Screen key={path} />} />)}
            <Route path="/account" element={<Account />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </FeedbackProvider>
    </BrowserRouter>
  )
}
