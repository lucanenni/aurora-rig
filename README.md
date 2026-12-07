<div align="center">

<img src="docs/img/logo.png" width="112" alt="Aurora RIG">

# Aurora RIG

**Editor de timbres para as pedaleiras CUVAVE / M-VAVE CUBE Baby.**
Knobs, presets, uma pedaleira montada na tela e gabinetes (IR) próprios, direto pelo cabo USB.

![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011-2b2f36?logo=windows&logoColor=white)
![Go](https://img.shields.io/badge/Go-launcher-00add8?logo=go&logoColor=white)
![Web MIDI](https://img.shields.io/badge/Web%20MIDI-SysEx-9a6bff)
![Sem build](https://img.shields.io/badge/interface-HTML%20%2B%20JS%20puro-3fb8ff)
[![Licença MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-4af0b0)](LICENSE)

<img src="docs/img/editor.png" alt="Editor do Aurora RIG" width="900">

</div>

---

## Destaques

| | |
|---|---|
| 🎛️ **Editor ao vivo** | Os 10 knobs e os 3 footswitches da CUBE na tela. Cada mudança vai para o pedal na hora. |
| 🧩 **Monte sua pedaleira** | Arraste um drive, uma modulação e um eco para a tábua e escolha o gabinete: o conjunto vira o preset. |
| 🎸 **Clássicos** | 49 pedais de visual próprio que levam o preset para perto de um som famoso, com **Comparar Antes/Depois**. |
| 🔊 **Gabinetes (IR)** | Troque a IR dos gabinetes 1 a 8 por um `.wav` seu ou por uma das 15 caixas da base, sempre com o original guardado. |
| 📚 **Biblioteca** | Timbres prontos e os seus, com busca por estilo e exportação em JSON. |
| 🛟 **Backup** | O banco do pedal é salvo ao conectar e antes de cada gravação. |
| 🎯 **Afinador** | Guitarra e baixo (4, 5 e 6 cordas), pela entrada de áudio do computador. |
| 🧪 **Simular** | Toda a interface funciona sem o pedal, para conhecer ou testar. |

Funciona com as três versões da CUBE Baby: **Guitarra**, **Baixo** e **Violão (AC)**. O seletor no topo troca o painel
inteiro (knobs, cores, pedais, timbres e afinações).

## Telas

<table>
<tr>
<td width="50%"><img src="docs/img/pedaleira.png" alt="Monte sua pedaleira"><br><b>Pedaleira:</b> arraste os clássicos para a tábua e ela vira o preset, ao vivo.</td>
<td width="50%"><img src="docs/img/gabinetes.png" alt="Base de gabinetes"><br><b>Gabinetes:</b> 15 caixas com desenho e curva próprios, para ouvir e gravar no pedal.</td>
</tr>
</table>

## Versão web e idiomas

A interface também roda direto no navegador (Chrome ou Edge, por causa do Web MIDI com SysEx):
**https://lucanenni.github.io/aurora-rig/**. Está em português, inglês e italiano: o idioma segue o do
navegador e pode ser trocado no seletor do topo (as traduções ficam em `web/i18n-dict.js`).

> *Web version (English / Italiano): open the link above in Chrome or Edge, connect the pedal via USB and click
> Connect. The language follows your browser and can be changed from the selector in the header.*

## Como usar

1. Baixe o `AuroraRIG.exe` na página de **Releases**.
2. Feche outros programas que usem o MIDI do pedal (como o CubeSuite).
3. Ligue o pedal no USB, abra o Aurora RIG e clique em **Conectar**.

O app abre numa janela própria, ocupando a tela, e guarda tudo no seu computador
(`%LOCALAPPDATA%\AuroraRIG`). Ele usa o **Microsoft Edge WebView2**, que já vem no Windows 10 e 11.

> **Antes de trocar uma IR pela primeira vez:** clique em **Ler os 8 do pedal** e depois em **Baixar backup**.
> Assim os gabinetes de fábrica ficam guardados num arquivo seu, além de no app.

## Como funciona

```mermaid
flowchart LR
  A[AuroraRIG.exe] -->|serve a interface embutida| B[Janela WebView2]
  B -->|Web MIDI + SysEx| C((CUBE Baby))
  B -->|localStorage| D[(Timbres, pedaleira, backups)]
```

- **`main.go`**: abre a janela (sem barra de título), serve a interface em `127.0.0.1:47821` e libera o MIDI só para ela.
- **`web/`**: a interface inteira, em HTML, CSS e JavaScript puro, sem etapa de build.
- O protocolo é SysEx: `F0 <7 bits( 00 59 tipo tamanho conteúdo checksum )> F7`.
  O banco de presets tem 48 bytes (16 por preset) na memória 5. Cada knob também tem um endereço ao vivo.

<details>
<summary><b>Mapa dos knobs nas três versões</b></summary>

A posição do knob no painel define o byte do preset:

| posição | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---|---|---|---|---|---|---|---|---|---|
| byte | 5 | 9 | 3 | 7 | 4 | 6 | 8 | 2 | 1 | 0 |
| Guitarra | VOLUME | IR CAB | REVERB | MIX | FB | TIME | MOD | TONE | GAIN | TYPE |
| Baixo | VOLUME | IR CAB | TIME | SPACE | MOD | COMP | BASS | MID | TREB | BOOST |
| Violão | VOLUME | IR CAB | TIME | SPACE | MOD | ANTI FB | COMP | BASS | MID | TREB |

Os bytes 10, 11 e 12 são os footswitches. A versão Guitarra foi conferida num pedal real. As faixas de Baixo e Violão
ainda não foram testadas num pedal dessas versões; a gravação de IR fica bloqueada nelas até lá.

</details>

<details>
<summary><b>Gabinetes (IR)</b></summary>

Cada gabinete é um setor de 4096 bytes na flash (memória 0, a partir de `0x69000`): 4 bytes de presença,
volume em float32 e 512 amostras float32 a 48 kHz. O app reamostra qualquer `.wav` para 48 kHz, usa os primeiros
512 pontos (10,7 ms), suaviza o corte e normaliza o pico. **Ouvir no pedal** toca a IR na RAM, sem gravar.
**Gravar** apaga o setor, grava, lê tudo de volta e confere byte a byte.

As caixas da base são geradas no próprio app a partir da curva de resposta típica de cada uma (fase mínima).
São aproximações, não gravações dos gabinetes originais.

</details>

## Estrutura

```
aurora-rig/
├── main.go               # app do Windows: janela WebView2 + servidor local
├── go.mod / go.sum
├── rsrc_windows_amd64.syso  # ícone e versão do .exe (gerado de winres/)
├── winres/               # ícones e dados do executável
├── web/                  # a interface (vai embutida no .exe)
│   ├── index.html · app.css · app.js
│   ├── protocol.js       # SysEx, banco e modelos (Guitarra, Baixo, Violão)
│   ├── midi.js           # conexão com o pedal e o simulador
│   ├── ir.js             # formato dos gabinetes e leitura de WAV
│   ├── cablib.js         # base de gabinetes (curvas e desenhos)
│   ├── presets.js        # timbres prontos e clássicos
│   └── tuner.js          # afinador
├── tests/                # testes em Node, sem dependências
├── LICENSE               # MIT
└── docs/img/             # imagens deste README
```

## Desenvolver

Requisitos: **Go 1.27+** e **Node 20+** (só para os testes).

```powershell
npm test                                                   # protocolo, IR e afinador
go build -ldflags "-H windowsgui -s -w" -o AuroraRIG.exe .  # gera o executável
```

Para mexer só na interface, sirva a pasta `web/` e abra no Edge ou no Chrome:

```powershell
python -m http.server 47822 --directory web
```

Ao trocar o ícone, gere de novo o `rsrc_windows_amd64.syso` com
[`go-winres`](https://github.com/tc-hib/go-winres): `go-winres make --arch amd64`.

## Aviso

Projeto independente, sem ligação com a M-VAVE ou a CUVAVE. **CUBE Baby**, **M-VAVE** e **CUVAVE** são marcas
dos seus donos. Os pedais da aba Clássicos têm nome e visual próprios; o pedal famoso aparece só como referência
de som ("estilo …"). Gravar na memória do pedal é por sua conta: guarde um backup antes.

## Licença

[MIT](LICENSE): pode usar, copiar, modificar e distribuir, inclusive em projetos comerciais, mantendo o aviso de copyright.
