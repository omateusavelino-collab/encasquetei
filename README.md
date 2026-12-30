# Encasquetei

Jogo de pistas e palpites para **PC e Android**, construído com **HTML/CSS/JavaScript puro**, tabuleiro em 8 (`2D`, `2,5D` e `3D`) de 130 casas e empacotamento Android via **Capacitor + GitHub Actions**.

## O que o jogo inclui

- **Tabuleiro em 8 (2D, 2,5D e 3D)** com 130 casas (`INÍCIO` ao `FIM`) e acompanhamento dos peões coloridos (`board3d.js`).
- **301 cartas com 20 pistas cada** nas 5 categorias (**Pessoa, Lugar, Coisa, Ano e Digital**), com instruções especiais (*Perca a vez*, *Avance X casas*, *Volte X casas*).
- **Modo um aparelho ou vários celulares:** suporte a **Celulares** em rede com **QR Code** (`celulares.js`, `rede.js`, `qr.js`).
- **Leitor de QR próprio** (`leitor.js`), sem biblioteca e sem `BarcodeDetector`: funciona no Chrome e no Edge de computador, no Android, no Safari e no Firefox. A câmera só abre em `https` ou `localhost`; sem câmera, é possível colar o código.
- **Rodada até o fim:** errar não tira ninguém da carta; a vez passa e a carta segue até alguém acertar ou acabarem as 20 dicas.
- **1 minuto para responder** depois de abrir a dica, com contagem na mesa e no celular. Se o tempo acaba, a vez passa.
- **Roleta da categoria:** cada carta nova começa com uma roleta curtinha (cerca de 2 s) que para na categoria sorteada, na mesa e nos celulares. Toque para pular.
- **Ficha Azul errada passa a vez:** quem estava na vez não joga de novo; a vez segue para o próximo.
- **Pop-up com a palavra** ao acertar, quando ninguém acerta, ao pular a carta e no bônus.
- **Palpites tolerantes:** aceita acentos faltando, pequenos erros de digitação e, em Pessoa e Lugar, só parte do nome (ex.: “Frida” ou “Kahlo”).
- **Dicas menos óbvias:** a ordem das dicas é embaralhada a cada carta e `npm run verify` barra dicas que citam a resposta, a letra inicial ou o tamanho da palavra.
- **Celular com um QR só:** com internet, o celular conecta lendo um único QR. A conversa entre mesa e celular passa por um relé MQTT sobre WebSocket seguro (quatro servidores públicos em paralelo: EMQX, HiveMQ, Eclipse e Mosquitto), então não depende de conexão direta entre aparelhos e funciona em qualquer rede, inclusive Wi-Fi que isola aparelhos e 4G. Se a ligação cair (tela apagou, Wi-Fi oscilou), o celular volta sozinho para o mesmo assento. Sem internet, o pareamento manual de dois QRs (WebRTC direto) continua disponível.
- **Baralho com 301 cartas, sem repetição entre partidas:** cada aparelho lembra as cartas já jogadas e começa pelas inéditas.
- **Fichas Vermelhas, Ficha Amarela e Fichas Azuis** com pontuação fiel ao jogo e **Cartela-Bônus (`?`)**.
- **Funciona offline** como PWA e gera **APK Android** automático via GitHub Actions.

## Como rodar localmente

```bash
npm run verify
npm run dev
```

Acesse `http://localhost:8080` no navegador (ou abra `www/index.html` diretamente no PC).

## Como gerar / baixar o APK Android

- **Pelo GitHub Actions:** a cada push na `main`, o workflow `.github/workflows/build-apk.yml` compila o projeto Android com **Capacitor + Gradle** e disponibiliza o arquivo **`encasquetei.apk`** nos **Artifacts** da execução.
- **Por Release:** ao criar uma tag `v*` (ex: `v1.0.0`), o workflow anexa automaticamente o `encasquetei.apk` em uma **GitHub Release**.
