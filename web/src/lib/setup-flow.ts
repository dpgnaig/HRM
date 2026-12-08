// Cờ cho Gate biết màn hình "cài đặt thành công" đang hiện, để không chuyển trang sớm
// khi dữ liệu trạng thái vừa được tải lại (setup_done đã là true trên server).
let finishing = false

export const isFinishing = () => finishing
export const setFinishing = (v: boolean) => {
  finishing = v
}