//go:build !windows

// Aurora RIG no macOS e no Linux: abre a interface numa janela de aplicativo (sem barra de endereço) do
// Chrome, Edge, Brave, Chromium ou Vivaldi, com um perfil só do app. Esses navegadores têm Web MIDI com
// SysEx; o Safari e o WebKit do Linux não têm. O app fecha quando a janela fecha.
package main

import (
	"fmt"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"
)

const url = "http://" + addr + "/"

func main() {
	dados := pastaDados()
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		if jaEhONosso() { // outra cópia já está aberta: só mostra a janela dela
			if nav := acharNavegador(); nav != "" {
				_ = exec.Command(nav, argsNavegador(dados)...).Start()
			} else {
				abrirPadrao()
			}
			return
		}
		aviso(traduz("A porta 47821 está ocupada por outro programa.\n\nFeche-o e abra o Aurora RIG de novo.",
			"Port 47821 is being used by another program.\n\nClose it and open Aurora RIG again.",
			"El puerto 47821 está ocupado por otro programa.\n\nCiérralo y abre Aurora RIG de nuevo.",
			"La porta 47821 è occupata da un altro programma.\n\nChiudilo e riapri Aurora RIG."))
		os.Exit(1)
	}
	go func() { _ = http.Serve(ln, servidor()) }()

	sair := make(chan os.Signal, 1)
	signal.Notify(sair, os.Interrupt, syscall.SIGTERM, syscall.SIGHUP)

	nav := acharNavegador()
	if nav == "" {
		aviso(traduz("Não encontrei o Google Chrome, o Microsoft Edge, o Brave nem o Chromium.\n\n"+
			"O Aurora RIG vai abrir no navegador padrão, mas o pedal só conecta num desses (o Safari não tem Web MIDI). "+
			"Instale um deles e abra o app de novo.",
			"Google Chrome, Microsoft Edge, Brave or Chromium was not found.\n\n"+
				"Aurora RIG will open in the default browser, but the pedal only connects in one of these (Safari has no Web MIDI). "+
				"Install one of them and open the app again.",
			"No encontré Google Chrome, Microsoft Edge, Brave ni Chromium.\n\n"+
				"Aurora RIG se abrirá en el navegador predeterminado, pero el pedal solo se conecta en uno de ellos (Safari no tiene Web MIDI). "+
				"Instala uno y abre la app de nuevo.",
			"Google Chrome, Microsoft Edge, Brave o Chromium non trovati.\n\n"+
				"Aurora RIG si aprirà nel browser predefinito, ma il pedale si collega solo in uno di questi (Safari non ha Web MIDI). "+
				"Installane uno e riapri l’app."))
		abrirPadrao()
		esperarPagina(sair, 3*time.Minute)
		return
	}
	cmd := exec.Command(nav, argsNavegador(dados)...)
	inicio := time.Now()
	if err := cmd.Start(); err != nil {
		aviso(traduz("Não consegui abrir o navegador", "Could not open the browser", "No pude abrir el navegador", "Impossibile aprire il browser") + " (" + nav + "):\n" + err.Error())
		os.Exit(1)
	}
	fim := make(chan struct{})
	go func() { _ = cmd.Wait(); close(fim) }()
	select {
	case <-sair:
		_ = cmd.Process.Signal(syscall.SIGTERM)
		return
	case <-fim:
	}
	// O navegador entregou a janela a um processo que já estava aberto e saiu na hora:
	// o app continua enquanto a página der sinal de vida.
	if time.Since(inicio) < 8*time.Second {
		esperarPagina(sair, time.Minute)
	}
}

// esperarPagina segue servindo enquanto a página chamar /ping. Uma aba em segundo plano pode chamar
// só uma vez por minuto, por isso a folga é longa.
func esperarPagina(sair chan os.Signal, primeira time.Duration) {
	inicio := time.Now()
	t := time.NewTicker(2 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-sair:
			return
		case <-t.C:
		}
		ult := ultimoPing.Load()
		if ult == 0 {
			if time.Since(inicio) > primeira {
				return
			}
			continue
		}
		if time.Since(time.Unix(0, ult)) > 90*time.Second {
			return
		}
	}
}

// pastaDados: ~/Library/Application Support/AuroraRIG no macOS, ~/.config/AuroraRIG no Linux.
func pastaDados() string {
	base, err := os.UserConfigDir()
	if err != nil {
		base = os.TempDir()
	}
	d := filepath.Join(base, "AuroraRIG")
	_ = os.MkdirAll(d, 0o755)
	return d
}

func argsNavegador(dados string) []string {
	return []string{
		"--app=" + url,
		"--user-data-dir=" + filepath.Join(dados, "navegador"), // perfil próprio: timbres e backups ficam aqui
		"--no-first-run",
		"--no-default-browser-check",
		"--hide-crash-restore-bubble",
		"--window-size=1280,860",
		"--class=AuroraRIG", // Linux: o ícone do .desktop (StartupWMClass) fica na janela
	}
}

// acharNavegador procura um navegador com Web MIDI. AURORA_NAVEGADOR escolhe outro caminho.
func acharNavegador() string {
	if p := os.Getenv("AURORA_NAVEGADOR"); p != "" {
		if c, err := exec.LookPath(p); err == nil {
			return c
		}
	}
	if runtime.GOOS == "darwin" {
		home, _ := os.UserHomeDir()
		for _, app := range []string{
			"Google Chrome.app/Contents/MacOS/Google Chrome",
			"Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
			"Brave Browser.app/Contents/MacOS/Brave Browser",
			"Chromium.app/Contents/MacOS/Chromium",
			"Vivaldi.app/Contents/MacOS/Vivaldi",
		} {
			for _, dir := range []string{"/Applications", filepath.Join(home, "Applications")} {
				p := filepath.Join(dir, app)
				if st, err := os.Stat(p); err == nil && !st.IsDir() {
					return p
				}
			}
		}
		return ""
	}
	for _, n := range []string{
		"google-chrome", "google-chrome-stable", "chromium", "chromium-browser",
		"microsoft-edge", "microsoft-edge-stable", "brave-browser", "brave", "vivaldi", "vivaldi-stable",
	} {
		if p, err := exec.LookPath(n); err == nil {
			return p
		}
	}
	return ""
}

// jaEhONosso: a porta ocupada responde como o Aurora RIG?
func jaEhONosso() bool {
	c := http.Client{Timeout: 2 * time.Second}
	r, err := c.Get(url + "ping")
	if err != nil {
		return false
	}
	r.Body.Close()
	return r.Header.Get("X-Aurora-Rig") == "1"
}

func abrirPadrao() {
	if runtime.GOOS == "darwin" {
		_ = exec.Command("open", url).Start()
	} else {
		_ = exec.Command("xdg-open", url).Start()
	}
}

// aviso mostra uma caixa de mensagem (osascript no macOS; zenity ou kdialog no Linux) e escreve no terminal.
// idiomaSistema: pelo LC_ALL, LC_MESSAGES ou LANG.
func idiomaSistema() string {
	for _, k := range []string{"LC_ALL", "LC_MESSAGES", "LANG"} {
		if v := os.Getenv(k); v != "" {
			return idiomaDeLocale(v)
		}
	}
	return "pt"
}

func aviso(msg string) {
	fmt.Fprintln(os.Stderr, titulo+": "+msg)
	if runtime.GOOS == "darwin" {
		esc := strings.NewReplacer(`\`, `\\`, `"`, `\"`).Replace(msg)
		_ = exec.Command("osascript", "-e", `display dialog "`+esc+`" with title "`+titulo+`" buttons {"OK"} default button 1 with icon caution`).Run()
		return
	}
	if p, err := exec.LookPath("zenity"); err == nil {
		_ = exec.Command(p, "--warning", "--title="+titulo, "--no-markup", "--text="+msg).Run()
	} else if p, err := exec.LookPath("kdialog"); err == nil {
		_ = exec.Command(p, "--title", titulo, "--sorry", msg).Run()
	}
}
