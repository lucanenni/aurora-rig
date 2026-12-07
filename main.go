// Aurora RIG — app do Windows.
// Serve a interface (embutida no .exe) em 127.0.0.1 e mostra numa janela própria (WebView2, o motor do Edge),
// sem barra de título: o cabeçalho do app tem os botões de minimizar e fechar. A janela ocupa a área de
// trabalho do monitor (a barra de tarefas continua à vista). Web MIDI com SysEx é liberado só para esta janela.
package main

import (
	"embed"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"syscall"
	"unsafe"

	webview2 "github.com/jchv/go-webview2"
	"github.com/jchv/go-webview2/pkg/edge"
)

//go:embed web
var webFS embed.FS

//go:embed winres/icon-256.png
var iconePNG []byte

const (
	addr   = "127.0.0.1:47821" // porta fixa: a biblioteca, a pedaleira e os backups ficam no localStorage dessa origem
	titulo = "Aurora RIG"
)

func main() {
	if jaEstaAberto() {
		return
	}
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		aviso("A porta 47821 está ocupada por outro programa.\n\nFeche-o e abra o Aurora RIG de novo.")
		return
	}
	go func() { _ = http.Serve(ln, servidor()) }()

	dados := filepath.Join(os.Getenv("LOCALAPPDATA"), "AuroraRIG")
	migrarPerfil(dados)

	_ = os.Setenv("WEBVIEW2_DEFAULT_BACKGROUND_COLOR", "FF141210") // sem clarão branco ao abrir
	w := webview2.NewWithOptions(webview2.WebViewOptions{
		AutoFocus:     true,
		DataPath:      filepath.Join(dados, "janela"),
		WindowOptions: webview2.WindowOptions{Title: titulo, Width: 1280, Height: 860, Center: true},
	})
	if w == nil {
		aviso("Este computador não tem o Microsoft Edge WebView2.\n\nInstale em https://go.microsoft.com/fwlink/p/?LinkId=2124703 e abra de novo.")
		return
	}
	defer w.Destroy()
	liberarMIDI(w)

	hwnd := uintptr(w.Window())
	aplicarIcone(hwnd)
	semMoldura(hwnd)

	_ = w.Bind("janelaMinimizar", func() { w.Dispatch(func() { _, _, _ = pShowWindow.Call(hwnd, 6) }) }) // SW_MINIMIZE
	_ = w.Bind("janelaFechar", func() { w.Dispatch(w.Terminate) })
	w.Navigate("http://" + addr + "/")
	w.Run()
}

func servidor() http.Handler {
	sub, _ := fs.Sub(webFS, "web")
	files := http.FileServer(http.FS(sub))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-cache")
		if r.URL.Path == "/ping" { // versões antigas da página chamam
			w.WriteHeader(http.StatusNoContent)
			return
		}
		files.ServeHTTP(w, r)
	})
}

// liberarMIDI: o pedal é editado por Web MIDI com SysEx. Libera sem perguntar, só nesta janela
// (ela só abre a interface embutida no próprio .exe). Tipo 11 = MIDI_SYSTEM_EXCLUSIVE_MESSAGES.
func liberarMIDI(w webview2.WebView) {
	v := reflect.ValueOf(w).Elem().FieldByName("browser")
	if !v.IsValid() {
		return
	}
	v = reflect.NewAt(v.Type(), unsafe.Pointer(v.UnsafeAddr())).Elem()
	if c, ok := v.Interface().(*edge.Chromium); ok {
		c.SetPermission(edge.CoreWebView2PermissionKind(11), edge.CoreWebView2PermissionStateAllow)
	}
}

// migrarPerfil: até a versão anterior a interface abria numa janela do Edge, com perfil próprio.
// Na primeira abertura, copia o localStorage de lá (timbres, pedaleira, backups e originais das IRs).
func migrarPerfil(dados string) {
	destino := filepath.Join(dados, "janela", "EBWebView", "Default", "Local Storage")
	if _, err := os.Stat(destino); err == nil {
		return
	}
	for _, perfil := range []string{filepath.Join(dados, "browser")} {
		origem := filepath.Join(perfil, "Default", "Local Storage")
		if _, err := os.Stat(origem); err == nil {
			_ = copiarPasta(origem, destino)
			return
		}
	}
}

func copiarPasta(origem, destino string) error {
	return filepath.Walk(origem, func(p string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(origem, p)
		alvo := filepath.Join(destino, rel)
		if info.IsDir() {
			return os.MkdirAll(alvo, 0o755)
		}
		if info.Name() == "LOCK" {
			return nil
		}
		de, err := os.Open(p)
		if err != nil {
			return err
		}
		defer de.Close()
		para, err := os.Create(alvo)
		if err != nil {
			return err
		}
		defer para.Close()
		_, err = io.Copy(para, de)
		return err
	})
}

// ---------- janela (Windows) ----------

var (
	user32       = syscall.NewLazyDLL("user32.dll")
	kernel32     = syscall.NewLazyDLL("kernel32.dll")
	pCreateIcon  = user32.NewProc("CreateIconFromResourceEx")
	pSendMessage = user32.NewProc("SendMessageW")
	pMessageBox  = user32.NewProc("MessageBoxW")
	pGetLongPtr  = user32.NewProc("GetWindowLongPtrW")
	pSetLongPtr  = user32.NewProc("SetWindowLongPtrW")
	pMonitorFrom = user32.NewProc("MonitorFromWindow")
	pMonitorInfo = user32.NewProc("GetMonitorInfoW")
	pSetPos      = user32.NewProc("SetWindowPos")
	pShowWindow  = user32.NewProc("ShowWindow")
	pCreateMutex = kernel32.NewProc("CreateMutexW")
	pFindWindow  = user32.NewProc("FindWindowW")
	pIsIconic    = user32.NewProc("IsIconic")
	pSetFore     = user32.NewProc("SetForegroundWindow")
)

type ret struct{ E, T, D, B int32 }
type infoMonitor struct {
	Tam        uint32
	Tela, Area ret
	Flags      uint32
}

// semMoldura tira a barra de título e as bordas e cobre a área de trabalho do monitor
// (a tela menos a barra de tarefas). Minimizar e voltar pela barra de tarefas continuam funcionando.
func semMoldura(hwnd uintptr) {
	const (
		gwlStyle        = ^uintptr(15) // -16
		wsCaption       = 0x00C00000
		wsThickFrame    = 0x00040000
		wsMaximizeBox   = 0x00010000
		swpNoZOrder     = 0x0004
		swpFrameChanged = 0x0020
		swpShowWindow   = 0x0040
		monitorProximo  = 2
	)
	estilo, _, _ := pGetLongPtr.Call(hwnd, gwlStyle)
	_, _, _ = pSetLongPtr.Call(hwnd, gwlStyle, estilo&^(wsCaption|wsThickFrame|wsMaximizeBox))
	mon, _, _ := pMonitorFrom.Call(hwnd, monitorProximo)
	mi := infoMonitor{Tam: uint32(unsafe.Sizeof(infoMonitor{}))}
	_, _, _ = pMonitorInfo.Call(mon, uintptr(unsafe.Pointer(&mi)))
	r := mi.Area
	_, _, _ = pSetPos.Call(hwnd, 0, uintptr(r.E), uintptr(r.T), uintptr(r.D-r.E), uintptr(r.B-r.T), swpNoZOrder|swpFrameChanged|swpShowWindow)
}

// jaEstaAberto: só uma janela por vez; a segunda cópia traz a primeira para a frente e sai.
func jaEstaAberto() bool {
	nome, _ := syscall.UTF16PtrFromString(`Local\AuroraRIG-instancia-unica`)
	_, _, e := pCreateMutex.Call(0, 0, uintptr(unsafe.Pointer(nome)))
	if e != syscall.Errno(183) { // ERROR_ALREADY_EXISTS
		return false
	}
	t, _ := syscall.UTF16PtrFromString(titulo)
	if h, _, _ := pFindWindow.Call(0, uintptr(unsafe.Pointer(t))); h != 0 {
		if min, _, _ := pIsIconic.Call(h); min != 0 {
			_, _, _ = pShowWindow.Call(h, 9) // SW_RESTORE
		}
		_, _, _ = pSetFore.Call(h)
	}
	return true
}

func aplicarIcone(hwnd uintptr) {
	for _, t := range []struct{ tipo, tam uintptr }{{1, 256}, {0, 32}} { // ICON_BIG, ICON_SMALL
		h, _, _ := pCreateIcon.Call(uintptr(unsafe.Pointer(&iconePNG[0])), uintptr(len(iconePNG)), 1, 0x00030000, t.tam, t.tam, 0)
		if h != 0 {
			_, _, _ = pSendMessage.Call(hwnd, 0x0080, t.tipo, h) // WM_SETICON
		}
	}
}

func aviso(msg string) {
	t, _ := syscall.UTF16PtrFromString(titulo)
	m, _ := syscall.UTF16PtrFromString(msg)
	_, _, _ = pMessageBox.Call(0, uintptr(unsafe.Pointer(m)), uintptr(unsafe.Pointer(t)), 0x30)
}
