import { createContext, useContext } from 'react'

export type SettingsTab = 'cookie' | 'interval' | 'workstart' | 'telegram' | 'redmine' | 'remote' | 'password' | 'data'

interface SettingsApi {
  /** Mở hộp thoại Cài đặt, tuỳ chọn nhảy tới một mục. */
  open: (tab?: SettingsTab) => void
}

export const SettingsContext = createContext<SettingsApi>({ open: () => {} })

export const useSettings = () => useContext(SettingsContext)