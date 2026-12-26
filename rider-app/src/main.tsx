import '@fontsource-variable/public-sans'
import '@fontsource/open-sauce-one/400.css'
import '@fontsource/open-sauce-one/500.css'
import '@fontsource/open-sauce-one/600.css'
import '@fontsource/open-sauce-one/700.css'
import './index.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { whenSignedOut } from './lib/api'
import { startWorker } from './lib/install'
import { forgetPush } from './lib/push'

// The app lives under /rider/. Without the last slash, the service worker and the installed app do not know the page.
if (`${location.pathname}/` === import.meta.env.BASE_URL) history.replaceState(null, '', `${import.meta.env.BASE_URL}${location.search}${location.hash}`)
startWorker()
whenSignedOut(forgetPush)
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
