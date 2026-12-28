# Escasquetei

Jogo de pistas e palpites para **PC e Android**, construído com **HTML/CSS/JavaScript puro**, tabuleiro em 8 (`2D`, `2,5D` e `3D`) de 130 casas e empacotamento Android via **Capacitor + GitHub Actions**.

## O que o jogo inclui

- **Tabuleiro em 8 (2D, 2,5D e 3D)** com 130 casas (`INÍCIO` ao `FIM`) e acompanhamento dos peões coloridos (`board3d.js`).
- **20 pistas por carta** nas 5 categorias (**Pessoa, Lugar, Coisa, Ano e Digital**), com instruções especiais (*Perca a vez*, *Avance X casas*, *Volte X casas*).
- **Modo um aparelho ou vários celulares:** suporte a **Celulares** em rede com **QR Code** (`celulares.js`, `rede.js`, `qr.js`).
- **Leitor de QR próprio** (`leitor.js`), sem biblioteca e sem `BarcodeDetector`: funciona no Chrome e no Edge de computador, no Android, no Safari e no Firefox. A câmera só abre em `https` ou `localhost`; sem câmera, é possível colar o código.
- **Fichas Vermelhas, Ficha Amarela e Fichas Azuis** com pontuação fiel ao jogo e **Cartela-Bônus (`?`)**.
- **Funciona offline** como PWA e gera **APK Android** automático via GitHub Actions.

## Como rodar localmente

```bash
npm run verify
npm run dev
```

Acesse `http://localhost:8080` no navegador (ou abra `www/index.html` diretamente no PC).

## Como gerar / baixar o APK Android

- **Pelo GitHub Actions:** a cada push na `main`, o workflow `.github/workflows/build-apk.yml` compila o projeto Android com **Capacitor + Gradle** e disponibiliza o arquivo **`escasquetei.apk`** nos **Artifacts** da execução.
- **Por Release:** ao criar uma tag `v*` (ex: `v1.0.0`), o workflow anexa automaticamente o `escasquetei.apk` em uma **GitHub Release**.
