import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Actions, Panel } from '@/components/settings/Panel'
import { api } from '@/lib/api'
import { useAppState } from '@/hooks/useAppState'

/** Giờ vào làm: mốc để đếm ngày đi muộn trên biểu đồ. Để trống thì chỉ dùng trạng thái HRM ghi nhận. */
export function WorkStartSettings() {
  const state = useAppState()
  const qc = useQueryClient()
  const [value, setValue] = useState(state.work_start)
  const valid = value === '' || /^([01]?\d|2[0-3]):[0-5]\d$/.test(value)

  const save = useMutation({
    mutationFn: () => api.saveWorkStart(value),
    onSuccess: () => {
      toast.success(value ? `Đã đặt giờ vào làm ${value}` : 'Đã xoá giờ vào làm')
      void qc.invalidateQueries({ queryKey: ['state'] })
    },
    onError: (e) => toast.error(e.message),
  })

  return (
    <div className="space-y-4">
      <Panel title="Giờ vào làm" desc="Định dạng HH:MM, ví dụ 08:30. Để trống nếu chỉ muốn dùng trạng thái của HRM.">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="space-y-2">
            <Label htmlFor="workstart">Giờ vào làm</Label>
            <Input id="workstart" className="w-36" placeholder="08:30" value={value} onChange={(e) => setValue(e.target.value.trim())} />
          </div>
          <Actions>
            <Button disabled={!valid || save.isPending || value === state.work_start} onClick={() => save.mutate()}>
              Lưu
            </Button>
          </Actions>
        </div>
        {!valid && <p className="text-sm text-destructive">Nhập giờ dạng HH:MM, ví dụ 08:30.</p>}
      </Panel>

      <Panel title="Cách tính ngày đi muộn">
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
          <li>Ngày có giờ check-in sau mốc này được tính là đi muộn trên biểu đồ ở Tổng quan.</li>
          <li>Ngày nào HRM ghi trạng thái muộn cũng được tính.</li>
        </ul>
      </Panel>
    </div>
  )
}
