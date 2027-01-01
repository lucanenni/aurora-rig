// Aurora RIG no Windows: mostra a interface numa janela própria (WebView2, o motor do Edge),
// sem barra de título: o cabeçalho do app tem os botões de minimizar e fechar. A janela ocupa a área de
// trabalho do monitor (a barra de tarefas continua à vista).
package main

import (
	_ "embed"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"strings"
	"syscall"
	"unsafe"

	webview2 "github.com/jchv/go-webview2"
	"github.com/jchv/go-webview2/pkg/edge"
)

//go:embed winres/icon-256.png
var iconePNG []byte

func main() {
	if jaEstaAberto() {
		return
	}
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		aviso(traduz("A porta 47821 está ocupada por outro programa.\n\nFeche-o e abra o Aurora RIG de novo.",
			"Port 47821 is being used by another program.\n\nClose it and open Aurora RIG again.",
			"El puerto 47821 está ocupado por otro programa.\n\nCiérralo y abre Aurora RIG de nuevo.",
			"La porta 47821 è occupata da un altro programma.\n\nChiudilo e riapri Aurora RIG."))
		return
	}
	go func() { _ = http.Serve(ln, servidor()) }()

	dados := filepath.Join(os.Getenv("LOCALAPPDATA"), "AuroraRIG")
	migrarPerfil(dados)

	_ = os.Setenv("WEBVIEW2_DEFAULT_BACKGROUND_COLOR", "FF141210") // sem clarão branco ao abrir
	log.SetOutput(logAviso{})                                      // a biblioteca do WebView2 encerra com log.Fatal: sem console, o erro vira uma caixa de aviso
	w := webview2.NewWithOptions(webview2.WebViewOptions{
		AutoFocus:     true,
		DataPath:      filepath.Join(dados, "janela"),
		WindowOptions: webview2.WindowOptions{Title: titulo, Width: 1280, Height: 860, Center: true},
	})
	if w == nil {
		aviso(traduz("Este computador não tem o Microsoft Edge WebView2.\n\nInstale em https://go.microsoft.com/fwlink/p/?LinkId=2124703 e abra de novo.",
			"This computer does not have Microsoft Edge WebView2.\n\nInstall it from https://go.microsoft.com/fwlink/p/?LinkId=2124703 and open the app again.",
			"Esta computadora no tiene Microsoft Edge WebView2.\n\nInstálalo desde https://go.microsoft.com/fwlink/p/?LinkId=2124703 y abre la app de nuevo.",
			"Questo computer non ha Microsoft Edge WebView2.\n\nInstallalo da https://go.microsoft.com/fwlink/p/?LinkId=2124703 e riapri l’app."))
		return
	}
	defer w.Destroy()
	liberarMIDI(w)

	hwnd := uintptr(w.Window())
	aplicarIcone(hwnd)
	semMoldura(hwnd)

	_ = w.Bind("janelaMinimizar", func() { w.Dispatch(func() { _, _, _ = pShowWindow.Call(hwnd, 6) }) }) // SW_MINIMIZE
	_ = w.Bind("janelaFechar", func() { w.Dispatch(w.Terminate) })
	// abre a página de uma versão nova no navegador do sistema (só endereços do próprio projeto)
	_ = w.Bind("abrirPagina", func(u string) {
		if linkPermitido(u) {
			_ = exec.Command("rundll32", "url.dll,FileProtocolHandler", u).Start()
		}
	})
	w.Navigate("http://" + addr + "/")
	w.Run()
}

// liberarMIDI: o pedal é editado por Web MIDI com SysEx (tipo 11 = MIDI_SYSTEM_EXCLUSIVE_MESSAGES).
// Atenção: a go-webview2 usada não lê o tipo da permissão pedida (passa 0 no lugar do ponteiro), então isto hoje
// não tem efeito e o WebView2 pergunta uma vez e lembra a resposta. Não trocar por "permitir tudo": liberaria
// também câmera, microfone e o resto sem perguntar.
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

// idiomaSistema: o idioma da interface do Windows (LANGID primário: 0x16 português, 0x0a espanhol).
func idiomaSistema() string {
	id, _, _ := kernel32.NewProc("GetUserDefaultUILanguage").Call()
	switch id & 0x3ff {
	case 0x16:
		return "pt"
	case 0x0a:
		return "es"
	case 0x10:
		return "it"
	}
	return "en"
}

func aviso(msg string) {
	t, _ := syscall.UTF16PtrFromString(titulo)
	m, _ := syscall.UTF16PtrFromString(msg)
	_, _, _ = pMessageBox.Call(0, uintptr(unsafe.Pointer(m)), uintptr(unsafe.Pointer(t)), 0x30)
}

// logAviso mostra numa caixa os erros fatais da biblioteca do WebView2 (runtime corrompido ou atualizando,
// pasta de dados sem permissão). Sem isto o app só sumiria, porque o .exe não tem console.
// Os avisos comuns da biblioteca (que não encerram o app) são ignorados.
type logAviso struct{}

func (logAviso) Write(p []byte) (int, error) {
	msg := strings.TrimSpace(string(p))
	for _, comum := range []string{"invalid RPC message", "Error calling Webview2Loader", "Result:", "Warning:"} {
		if strings.Contains(msg, comum) {
			return len(p), nil
		}
	}
	aviso(traduz("O Aurora RIG não conseguiu abrir a janela (WebView2):", "Aurora RIG could not open its window (WebView2):", "Aurora RIG no pudo abrir la ventana (WebView2):", "Aurora RIG non è riuscito ad aprire la finestra (WebView2):") +
		"\n\n" + msg + "\n\n" +
		traduz("Reinicie o computador ou reinstale o WebView2 em https://go.microsoft.com/fwlink/p/?LinkId=2124703.",
			"Restart the computer or reinstall WebView2 from https://go.microsoft.com/fwlink/p/?LinkId=2124703.",
			"Reinicia la computadora o reinstala WebView2 desde https://go.microsoft.com/fwlink/p/?LinkId=2124703.",
			"Riavvia il computer o reinstalla WebView2 da https://go.microsoft.com/fwlink/p/?LinkId=2124703."))
	return len(p), nil
}
