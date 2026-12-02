# Textos visíveis ao usuário

Regra: a interface e as mensagens do Tuma descrevem **só como o produto funciona agora**, de forma simples e positiva.

## Proibido em copy visível

- Mencionar bug, correção, “já”, “agora”, “não mais”, “antes” (no sentido de versão antiga), “corrigido”, “a partir de agora”, “passou a”, “deixou de”.
- Explicar comportamento interno (“o arquivo em si não muda”, storage, extensões `.jpg`/`.png`, nomes técnicos).
- Comparar com versão anterior ou com o que “deixou de” acontecer.

## Preferir

- Frases curtas sobre o que o usuário **pode fazer**.
- Exemplo bom: “O nome do produto vem do arquivo. Para mudar, use Renomear.”
- Exemplo ruim: “No upload, o Tuma já grava o nome sem .jpg/.png — o arquivo em si não muda.”

## Checklist antes de merge

- [ ] Labels, dicas, placeholders, toasts e estados vazios falam só do fluxo atual
- [ ] Mensagens de erro amigáveis (via `toUserMessage` / `toClientError`), sem jargão
- [ ] Chat / WhatsApp / prompt de sistema sem citar bugs, extensões ou detalhes internos
- [ ] Não há “changelog” disfarçado de dica de UI

## Onde olhar

- `frontend/app`, `frontend/components`, `frontend/lib` (strings de UI)
- Respostas ao cliente em `backend/src/routes` e serviços WhatsApp/chat
- Prompts: `chatNodeLlmLight.js`, `cloudChatService.js`
