import { createRoot } from 'react-dom/client'
import { connect } from './bridge'
import './CallTree.css'
import { CallsApp } from './CallsApp.component'
import './frame.css'

const page = createRoot(document.getElementById('calls-root') as HTMLElement)
connect((state) => page.render(<CallsApp state={state} />))
