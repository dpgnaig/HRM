import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Actions, Panel } from '@/components/settings/Panel'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { api, type ChatInfo } from '@/lib/api'
import { useAppState } from '@/hooks/useAppState'

// Thời gian chờ tin nhắn mới khi tìm chat ID. Server giới hạn tối đa 60 giây.
const WAIT_SECONDS = 45

/** Cấu hình bot Telegram: token, chat ID, gửi tin thử. Dùng ở màn hình cài đặt và trang Cài đặt. */
export function TelegramSettings() {
  const { bot } = useAppState()
  const qc = useQueryClient()
  const [token, setToken] = useState('')
  const [verified, setVerified] = useState('')
  const [chat, setChat] = useState(bot.chat_id)
  const [chats, setChats] = useState<ChatInfo[] | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)

  const refresh = () => qc.invalidateQueries({ queryKey: ['state'] })
  const onError = (e: Error) => toast.error(e.message)

  const verify = useMutation({
    mutationFn: () => api.telegramVerify(token.trim()),
    onSuccess: (r) => {
      setVerified(r.username)
      toast.success(`Token hợp lệ, bot @${r.username}`)
    },
    onError,
  })
  const saveToken = useMutation({
    mutationFn: () => api.saveTelegram({ token: token.trim() }),
    onSuccess: () => {
      toast.success('Đã lưu token')
      setToken('') // không giữ token trong bộ nhớ trang sau khi lưu
      setVerified('')
      void refresh()
    },
    onError,
  })
  const detect = useMutation({
    mutationFn: () => api.telegramChats(WAIT_SECONDS),
    onSuccess: (r) => {
      setChats(r.chats)
      if (r.chats.length === 0) toast.info('Chưa thấy tin nhắn nào gửi tới bot. Hãy nhắn bot rồi bấm tìm lại.')
    },
    onError,
  })
  const saveChat = useMutation({
    mutationFn: () => api.saveTelegram({ chat_id: chat.trim() }),
    onSuccess: () => {
      toast.success('Đã lưu chat ID, bot bắt đầu nhận lệnh')
      void refresh()
    },
    onError,
  })
  const test = useMutation({
    mutationFn: api.telegramTest,
    onSuccess: () => toast.success('Đã gửi tin thử, hãy kiểm tra Telegram'),
    onError,
  })
  const clear = useMutation({
    mutationFn: api.clearTelegram,
    onSuccess: () => {
      toast.success('Đã gỡ cấu hình bot')
      setChat('')
      setChats(null)
      void refresh()
    },
    onError,
  })

  return (
    <div className="space-y-4">
      <Panel
        step={1}
        title={
          <span className="flex flex-wrap items-center gap-2">
            Token bot
            {bot.configured && <Badge variant="secondary">@{bot.username}</Badge>}
            {bot.configured && <Badge variant={bot.running ? 'secondary' : 'outline'}>{bot.running ? 'Đang nhận lệnh' : 'Chưa nhận lệnh'}</Badge>}
          </span>
        }
        desc={
          <>
            Chat với <span className="font-medium text-foreground">@BotFather</span>, gõ <code className="rounded bg-muted px-1">/newbot</code> và copy token.
          </>
        }
      >
        <Label htmlFor="token" className="sr-only">
          Token bot
        </Label>
        <Input
          id="token"
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder={bot.configured ? `${bot.token_hint} (đã lưu, nhập để thay)` : '123456:ABC-DEF...'}
          value={token}
          onChange={(e) => {
            setToken(e.target.value)
            setVerified('')
          }}
        />
        {verified && <p className="text-sm text-green-600">Token hợp lệ: @{verified}</p>}
        <Actions>
          <Button variant="outline" disabled={!token.trim() || verify.isPending} onClick={() => verify.mutate()}>
            Kiểm tra
          </Button>
          <Button disabled={!token.trim() || saveToken.isPending} onClick={() => saveToken.mutate()}>
            Lưu token
          </Button>
        </Actions>
      </Panel>

      <Panel
        step={2}
        title="Chat ID"
        desc={
          bot.configured
            ? `Chỉ chat này được ra lệnh cho bot và nhận thông báo. Bấm "Tìm chat ID", rồi mở @${bot.username} trên Telegram và gửi một tin bất kỳ (chờ tối đa ${WAIT_SECONDS} giây).`
            : 'Chỉ chat này được ra lệnh cho bot và nhận thông báo. Lưu token trước.'
        }
        className={!bot.configured ? 'opacity-60' : undefined}
      >
        <Label htmlFor="chat" className="sr-only">
          Chat ID
        </Label>
        <Input
          id="chat"
          inputMode="numeric"
          autoComplete="off"
          placeholder="ví dụ 123456789"
          disabled={!bot.configured}
          value={chat}
          onChange={(e) => setChat(e.target.value)}
        />
        {detect.isPending && (
          <p className="rounded-md bg-amber-500/10 px-3 py-2 text-sm font-medium text-amber-700 dark:text-amber-400">
            Hãy nhắn một tin bất kỳ cho @{bot.username} trên Telegram ngay bây giờ…
          </p>
        )}
        {chats && chats.length > 0 && (
          <ul className="divide-y rounded-md border bg-background text-sm">
            {chats.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2 px-3 py-2">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{c.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {c.type}, {c.id}
                  </span>
                </span>
                <Button size="sm" variant="outline" onClick={() => setChat(c.id)}>
                  Chọn
                </Button>
              </li>
            ))}
          </ul>
        )}
        <Actions>
          <Button variant="outline" disabled={!bot.configured || detect.isPending} onClick={() => detect.mutate()}>
            {detect.isPending ? 'Đang chờ tin nhắn…' : 'Tìm chat ID'}
          </Button>
          <Button disabled={!bot.configured || !chat.trim() || saveChat.isPending} onClick={() => saveChat.mutate()}>
            Lưu chat ID
          </Button>
        </Actions>
      </Panel>

      <Panel step={3} title="Thử và quản lý" desc="Gửi một tin thử để chắc chắn bot hoạt động, hoặc gỡ cấu hình bot.">
        <Actions className="justify-between">
          {bot.configured ? (
            <Button variant="destructive" onClick={() => setConfirmClear(true)}>
              Gỡ bot
            </Button>
          ) : (
            <span />
          )}
          <Button variant="outline" disabled={!bot.configured || !bot.chat_id || test.isPending} onClick={() => test.mutate()}>
            Gửi tin thử
          </Button>
        </Actions>
      </Panel>

      <AlertDialog open={confirmClear} onOpenChange={setConfirmClear}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Gỡ cấu hình bot Telegram?</AlertDialogTitle>
            <AlertDialogDescription>
              Xoá token và chat ID đã lưu. Bot ngừng nhận lệnh và bạn không còn nhận thông báo khi session hết hạn.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Giữ lại</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => clear.mutate()}>
              Gỡ
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}