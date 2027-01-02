# Tinteiro — escritório de escrita

App pessoal para escrever livros: manuscrito em capítulos/cenas, quadro de cartões, esboço em tabela,
texto contínuo, fichas completas de personagem, worldbuilding com mapas, linha do tempo, mapa de relações,
metas de escrita, snapshots de versões e exportação para Word/PDF. Funciona offline e sincroniza
tablet ⇄ computador pelo Google Drive.

## Instalar

Baixe os instaladores na página **Releases** do repositório (https://github.com/guigon96-glitch/Escritor/releases):

| Onde | Arquivo | Observação |
|---|---|---|
| Windows | `Tinteiro-Setup-x.y.z.exe` | App completo, funciona offline. Se aparecer “O Windows protegeu o computador”: **Mais informações → Executar assim mesmo**. |
| Tablet Android | `Tinteiro.apk` | Abre o Tinteiro em tela cheia (usa o Chrome por baixo). Precisa do site publicado no GitHub Pages. |

Os instaladores são gerados automaticamente pelo GitHub (`.github/workflows/instaladores.yml`) a cada atualização
da branch `main`, ou manualmente em **Actions → Gerar instaladores → Run workflow**. A versão mais nova fica
sempre marcada como *Latest* na página Releases.

Os dados ficam no aparelho (funciona sem internet). O botão **☁ Sincronizar** junta as alterações dos dois
aparelhos no Drive (item por item, a edição mais recente vence) e cria um backup datado por dia
(últimos 30 ficam na pasta *Tinteiro – Backups*).

### Tirar a barra de endereço do app Android (opcional)

O Android só esconde a barra de endereço se o arquivo `assetlinks.json` estiver na raiz do domínio.
Crie um repositório chamado `guigon96-glitch.github.io`, com Pages ativado, contendo o arquivo
`.well-known/assetlinks.json` (cópia de `public/.well-known/assetlinks.json` deste projeto).

### Chave de assinatura do Android

O APK é assinado com `android/app/tinteiro.keystore` (incluída no repositório para manter as atualizações
compatíveis). Para usar uma chave privada, gere outra e cadastre em *Settings → Secrets → Actions* o segredo
`ANDROID_KEYSTORE_BASE64` (e, se mudar as senhas, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`).

## Atualizações

Cada envio para a branch `main` gera uma versão `v0.3.N` em Releases, com a lista de novidades.

- **Windows:** o app verifica ao abrir e a cada 4 h, baixa sozinho e mostra “Reiniciar e atualizar”.
- **Android:** o app avisa “Nova versão disponível” → **Baixar e instalar** abre o download do APK; toque em *Atualizar*.
- Em **Ajustes → Sobre e atualizações** dá para ver a versão e procurar atualização na hora.

## Ferramentas

Planejar: linha do tempo (vertical ou horizontal com faixas por personagem/lugar), grade de enredo (linhas narrativas × capítulos),
estrutura narrativa (Três atos, Save the Cat, Jornada do Herói, Sete pontos) e mapa de relações.
Analisar: metas/estatísticas e análise de estilo (repetições, frases longas, diálogo, advérbios).
Manuscrito: cartões, tabela, texto contínuo e quadro por status. Exporta Word, EPUB, PDF, página web (HTML), Markdown, texto,
esboço OPML e LaTeX. O título dos capítulos aceita marcadores (`Capítulo <$n>`, `<$R>`, `Capítulo <$W>`, `<$t>`).
No Windows o PDF é gerado direto, com marcadores pelos capítulos e, se quiser, com tags de acessibilidade.
No editor, nomes de personagens e lugares ficam sublinhados — toque para ver a ficha. O botão 🔊 lê em voz alta a cena
(ou o trecho selecionado). Na Consulta do Windows, 📥 salva o texto da página aberta em Pesquisa, com o link da fonte.

## IA local (LM Studio)

A aba **IA** do painel da direita fica ao lado do texto. A IA roda no seu computador, pelo LM Studio, e nunca altera o texto do livro.

1. Instale o LM Studio (https://lmstudio.ai) e abra.
2. Na aba de busca (🔍 Discover), procure `bartowski/MN-12B-Mag-Mell-R1-GGUF` e baixe o arquivo `MN-12B-Mag-Mell-R1-Q3_K_M.gguf` (ou `IQ3_M`), com cerca de 6 GB.
3. Na aba **Developer** (ícone `>_`), clique em **Select a model to load** e escolha o Mag-Mell. Antes de carregar, ligue **Manually choose model load parameters** e ajuste:
   - **Context Length:** 12288 (a análise de capítulos e as fichas precisam disso)
   - **GPU Offload:** o máximo
   - **K Cache / V Cache Quantization:** desligados
4. Ainda em **Developer**, abra **Settings** e ligue **Enable CORS**. Depois ligue a chave **Status: Running** (Start Server). A porta tem que ser **1234**.
5. Teste no navegador: `http://localhost:1234/v1/models` deve mostrar o modelo. O app espera o nome `mn-12b-mag-mell-r1`.
6. No Tinteiro, abra uma cena e abra a aba **IA** do painel da direita:
   - **💬 Chat:** selecione um trecho (ou nada, para a cena inteira), escolha o modo e envie. As respostas ficam no painel, com o botão **Copiar**.
   - **🔄 Fichas e linha do tempo:** **Analisar a cena aberta**, revise as sugestões e clique em **Aplicar**.

Se aparecer "Não consegui falar com o servidor de IA": o servidor não está ligado ou o CORS está desligado. Se aparecer "modelo não carregado": o nome em `/v1/models` é diferente; em desenvolvimento, ponha esse nome em `LLM_MODEL` no `.env` (veja `.env.example`). No Android a IA não funciona, porque `localhost` no celular é o próprio celular.

## Analisar capítulos pelo Claude ou Antigravity (MCP, só no Windows)

O app do Windows inclui um servidor MCP: o Claude ou o Antigravity, no mesmo computador, lê cada capítulo, analisa e grava as notas
no Tinteiro, sem copiar e colar e sem a IA local.

1. No Tinteiro, abra **painel da direita → IA → Capítulos → Conectar ao Claude ou Antigravity (MCP)**.
2. **Claude Code:** copie o comando e rode no terminal. **Antigravity:** copie o JSON e cole em *MCP Servers → Manage MCP Servers → View raw config*.
   **Claude Desktop:** cole o JSON em *Configurações → Desenvolvedor → Editar configuração*. Se o arquivo já tiver outros servidores,
   acrescente só a parte `"tinteiro": {…}` dentro de `mcpServers`. Reinicie o programa.
3. Com o Tinteiro aberto no livro, peça: *“analise os capítulos pendentes do Tinteiro, um por vez”*.

Para mudar o texto, peça o que quer: *“no capítulo 3, deixe o diálogo do Kael mais seco”*. Antes de cada alteração, o Tinteiro guarda a
versão anterior das cenas mudadas em **painel da direita → Versões**, onde dá para comparar e restaurar. Ficam os 10 backups mais recentes de cada
capítulo; os snapshots que você tira à mão não entram nessa conta.

**Fotos de lugares e objetos:** o Tinteiro não gera imagens; quem gera é o programa conectado. Num que gere, como o Antigravity (Gemini), peça:
*“crie as fotos dos lugares e objetos sem foto e grave no Tinteiro”*. Imagens feitas em outro lugar também servem: salve numa pasta com o nome de cada ficha e peça
*“coloque as imagens da pasta X nos lugares e objetos do Tinteiro”*. Foto que já existe só é trocada se você pedir. Personagens ficam de fora.

Ferramentas: `listar_capitulos`, `pedir_analise`, `gravar_analise`, `ler_capitulo`, `alterar_texto`, `listar_lugares_e_objetos` e `gravar_foto`. Só `alterar_texto` muda o texto do livro. Análise com justificativas suas só é
substituída com a sua confirmação. O texto do capítulo é enviado ao serviço de IA que você usar. O claude.ai no navegador e as sessões
na nuvem não alcançam o app, porque ele roda no seu computador. Depois de uma atualização do Tinteiro, reconecte o servidor (`/mcp` no Claude Code).

## Configurar o Google Drive (uma vez)

Você cria **duas credenciais no mesmo projeto do Google**: “Aplicativo da Web” (usada pelo tablet/site) e
“App para computador” (usada pelo app do Windows, que pede também a chave secreta). Como são do mesmo projeto,
enxergam os mesmos arquivos. Na *Tela de permissão OAuth*, clique em **Publicar app** (“Em produção”) para o
Google não desconectar a cada 7 dias.

1. console.cloud.google.com → crie um projeto → **APIs e serviços → Biblioteca** → ative **Google Drive API**.
2. **Tela de permissão OAuth**: tipo Externo; adicione seu e‑mail em *Usuários de teste*.
3. **Credenciais → ID do cliente OAuth → Aplicativo da Web**. Em *Origens JavaScript autorizadas* coloque o
   endereço onde o app está publicado (ex.: `https://SEU-USUARIO.github.io`) e `http://localhost:5173` se for testar no PC.
4. Copie o Client ID e cole em **Ajustes → Configurar Google Drive** (ou defina a variável `GOOGLE_CLIENT_ID`
   no repositório, em *Settings → Secrets and variables → Actions → Variables*, para já vir preenchido).

O app usa a permissão `drive.file`: só enxerga os arquivos que ele mesmo criou.

## Publicar (GitHub Pages)

1. Crie um repositório no GitHub e envie este código para a branch `main`.
2. No repositório: **Settings → Pages → Source: GitHub Actions**.
3. A cada push, o workflow `.github/workflows/deploy.yml` publica em `https://SEU-USUARIO.github.io/NOME-DO-REPO/`.

## Rodar no computador (desenvolvimento)

```bash
npm install
npm run dev
```

## Atalhos

- `Ctrl+S` salvar agora (o app já salva sozinho) · `Ctrl+F` buscar/substituir no documento
- `F11` ou `Ctrl+Shift+Enter` modo composição (tela cheia) · `Esc` sai
- Digitar `- ` no início do parágrafo vira travessão de diálogo (—)
- Clique direito (ou ⋯) em qualquer item da estrutura: renomear, mover, duplicar, lixeira
