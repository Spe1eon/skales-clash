import { useCallback } from 'react'
import { useAppConfig } from './use-app-config'
import { useGroups } from './use-groups'
import { mihomoChangeProxy, mihomoCloseAllConnections } from '@renderer/utils/ipc'

export function useSelectProxy(): (group: string, proxy: string) => Promise<void> {
  const { appConfig } = useAppConfig()
  const { mutate } = useGroups()
  const autoClose = appConfig?.autoCloseConnection ?? true
  return useCallback(
    async (group, proxy) => {
      await mihomoChangeProxy(group, proxy)
      try {
        if (autoClose) await mihomoCloseAllConnections(group)
      } finally {
        await mutate()
        window.electron.ipcRenderer.send('updateTrayMenu')
      }
    },
    [autoClose, mutate]
  )
}
