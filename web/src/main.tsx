import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api'
import 'animate.css/source/_vars.css'
import 'animate.css/source/_base.css'
import 'animate.css/source/attention_seekers/heartBeat.css'
import 'animate.css/source/fading_entrances/fadeIn.css'
import 'animate.css/source/sliding_entrances/slideInLeft.css'
import App from './App'
import './index.css'

// Lỗi 401 ở một truy vấn khác (phiên web hết hạn giữa chừng) làm tải lại trạng thái, để Gate đưa về màn hình khoá.
// Riêng chính truy vấn "state" thì không được tải lại khi lỗi 401, nếu không sẽ lặp vô hạn ở màn hình khoá.
const is401 = (e: unknown) => e instanceof ApiError && e.status === 401
const qc: QueryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (e, query) => {
      if (is401(e) && query.queryKey[0] !== 'state') void qc.invalidateQueries({ queryKey: ['state'] })
    },
  }),
  mutationCache: new MutationCache({
    onError: (e) => {
      if (is401(e)) void qc.invalidateQueries({ queryKey: ['state'] })
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      refetchOnWindowFocus: false,
      retry: (n, e) => !(e instanceof ApiError && e.status < 500) && n < 2,
    },
  },
})
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      <BrowserRouter>
        <App />
        <Toaster richColors position="top-right" />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
)