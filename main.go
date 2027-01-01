// Aurora RIG: serve a interface (embutida no executável) em 127.0.0.1 e a mostra numa janela própria.
// No Windows a janela é um WebView2 (main_windows.go). No macOS e no Linux é uma janela de aplicativo do
// Chrome, Edge, Brave ou Chromium (main_unix.go): o WebKit do Safari e do Linux não tem Web MIDI.
package main

import (
	"embed"
	"io/fs"
	"net/http"
	"strings"
	"sync/atomic"
	"time"
)

//go:embed web
var webFS embed.FS

const (
	addr   = "127.0.0.1:47821" // porta fixa: a biblioteca, a pedaleira e os backups ficam no localStorage dessa origem
	titulo = "Aurora RIG"
)

// paginaDoProjeto: o único endereço que o app abre no navegador do sistema (a página das versões).
const paginaDoProjeto = "https://github.com/lucasrmonteiro07/aurora-rig/"

// traduz escolhe a frase pelo idioma do sistema (os avisos do programa aparecem antes da tela do app).
func traduz(pt, en, es, it string) string {
	switch idiomaSistema() {
	case "pt":
		return pt
	case "es":
		return es
	case "it":
		return it
	}
	return en
}

// idiomaDeLocale: "pt_BR.UTF-8", "es-AR", "it_IT", "en_US" → "pt", "es", "it", "en".
func idiomaDeLocale(l string) string {
	l = strings.ToLower(l)
	switch {
	case strings.HasPrefix(l, "pt"):
		return "pt"
	case strings.HasPrefix(l, "es"):
		return "es"
	case strings.HasPrefix(l, "it"):
		return "it"
	case l == "" || l == "c" || l == "posix":
		return "pt"
	}
	return "en"
}

func linkPermitido(u string) bool {
	if !strings.HasPrefix(u, paginaDoProjeto) || len(u) == len(paginaDoProjeto) || strings.ContainsAny(u, ` "<>^{|}%`) || strings.Contains(u, "..") {
		return false
	}
	for _, r := range u {
		if r < 0x21 || r == 0x5c || r == 0x60 || r > 0x7e {
			return false
		}
	}
	return true
}

// ultimoPing: a página chama /ping a cada 4 s enquanto está aberta (unix nano).
var ultimoPing atomic.Int64

func servidor() http.Handler {
	sub, _ := fs.Sub(webFS, "web")
	files := http.FileServer(http.FS(sub))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// só atende a própria janela: outro site no navegador não alcança o app (DNS rebinding)
		if r.Host != addr && r.Host != "localhost:47821" {
			http.Error(w, "acesso negado", http.StatusForbidden)
			return
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			http.Error(w, "método não permitido", http.StatusMethodNotAllowed)
			return
		}
		h := w.Header()
		h.Set("Cache-Control", "no-cache")
		h.Set("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' https://api.github.com; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("X-Frame-Options", "DENY")
		if r.URL.Path == "/ping" {
			// só a própria página mantém o app vivo (um <img src=…/ping> de outro site não conta);
			// a outra cópia do app, que não manda Sec-Fetch-Site, só quer o cabeçalho abaixo
			if s := r.Header.Get("Sec-Fetch-Site"); s == "" || s == "same-origin" {
				ultimoPing.Store(time.Now().UnixNano())
			}
			h.Set("X-Aurora-Rig", "1") // outra cópia do app reconhece que a porta é nossa
			w.WriteHeader(http.StatusNoContent)
			return
		}
		files.ServeHTTP(w, r)
	})
}
