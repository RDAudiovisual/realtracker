# RealTracker

Controle de tempo e precificação para editores de vídeo. App local para macOS
(Tauri 2), sem servidor e sem mensalidade: os dados ficam no banco SQLite do
próprio Mac.

## O que ele faz

- Timer por projeto e etapa do workflow de edição, com ciclos de foco/pausa
- Pausa automática quando você sai do Premiere e para de mexer no mouse/teclado,
  mostrando o tempo parado em dinheiro
- Custo da hora calculado dos seus custos reais (operação + pró-labore +
  depreciação de equipamentos ÷ horas faturáveis) — o único valor não editável
- Níveis de preço: piso, mínimo saudável e ideal
- Serviços precificados por horas estimadas × base hora, tudo editável
- Orçamento com diagnóstico contra o piso e proposta em PDF
- Planos recorrentes com quantidades ajustáveis
- Resumo do ano: faturado, tempo editando e hora média real
- Atualização automática pelo botão **Atualizar** em Configurações
  (GitHub Releases, artefato assinado)

## Desenvolvimento

```bash
npm install
npm run fonts        # baixa Geist/Archivo para fonts/ (binários fora do repo)
# Ícones: conjunto oficial (ampulheta) já versionado em src-tauri/icons/ e
# icon-poster.png. NÃO gerar a partir de SVG simplificado (regressão 0.2.0/0.2.1).
npm run tauri dev
```

## Publicar uma versão

1. Suba a versão em `package.json`, `src-tauri/Cargo.toml` e
   `src-tauri/tauri.conf.json`.
2. Crie e envie a tag: `git tag v0.3.0 && git push origin v0.3.0`.
3. O GitHub Actions compila (macOS universal), assina e publica o release
   com `latest.json`. Quem já tem o app atualiza pelo botão.

O secret `TAURI_SIGNING_PRIVATE_KEY` (Settings → Secrets and variables →
Actions) precisa conter a chave privada do updater. Sem ela, o release não
é assinado e o app recusa a atualização.

---

© Ruan Delmut / Delmut Audiovisual. Todos os direitos reservados.
