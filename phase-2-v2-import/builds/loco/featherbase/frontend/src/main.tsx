import React from 'react'
import ReactDOM from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from 'react-router'
import { router } from './routes'
import { ApiClientError } from './api/client'
import './index.css'

const root = document.getElementById('root')

if (!root) {
  throw new Error('No root element found')
}

// A 4xx answer won't change on retry (not found, refused): show it at once.
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (failures, error) =>
        !(error instanceof ApiClientError && error.status >= 400 && error.status < 500) && failures < 3,
    },
  },
})

ReactDOM.createRoot(root).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </React.StrictMode>,
)
