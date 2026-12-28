# Perfil 8 — Mesa Digital

Versão digital jogável do **Perfil 8**, construída com **HTML/CSS/JavaScript puro** (sem frameworks pesados), visual projetado pelo **Hallmark** (tema **Sticker**) e empacotamento Android via **Capacitor + GitHub Actions**.

## O que o jogo inclui

- **Tabuleiro dinâmico de 130 casas** (`INÍCIO` ao `FIM`) com suporte a **visão 3D / mesa** (`board3d.js`) e acompanhamento automático dos 6 peões coloridos.
- **20 pistas por carta** nas 5 categorias oficiais (**Pessoa, Lugar, Coisa, Ano e Digital**), com instruções especiais (*Perca a vez*, *Avance X casas*, *Volte X casas*).
- **Pontuação dupla fiel ao jogo:** quem acerta avança `20 − dicas usadas`; no modo **Mediador humano**, o mediador avança `1 casa por dica lida`.
- **Fichas Azuis (“Um palpite a qualquer hora”)** para palpites antecipados fora da vez.
- **Casas `?` (Cartela-Bônus)** com até 5 dicas e prêmio de `10 / 8 / 6 / 4 / 2` casas.
- **Editor de Cartas da Comunidade** salvo localmente no navegador/aparelho.
- **Funciona offline** como PWA e gera **APK Android** automático via GitHub Actions.

## Como rodar localmente

```bash
npm run verify
npm run dev
```

Acesse `http://localhost:8080` no navegador (ou abra `www/index.html` diretamente no PC).

## Como gerar / baixar o APK Android

- **Pelo GitHub Actions:** a cada push na `main`, o workflow `.github/workflows/build-apk.yml` compila o projeto Android com **Capacitor + Gradle** e disponibiliza o arquivo **`perfil-8.apk`** nos **Artifacts** da execução.
- **Por Release:** ao criar uma tag `v*` (ex: `v1.0.0`), o workflow anexa automaticamente o `perfil-8.apk` em uma **GitHub Release**.
