import { useQuery } from '@tanstack/react-query'
import { api, type AppState } from '@/lib/api'

/** Chỉ dùng bên trong các route đã qua <Gate/>, nơi /state chắc chắn đã có. */
export function useAppState(): AppState {
  const { data } = useQuery({ queryKey: ['state'], queryFn: api.state })
  return data as AppState
}