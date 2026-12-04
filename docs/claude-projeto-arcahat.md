# Instruções para o projeto Arcahat no Claude

Cole tudo abaixo da linha nas instruções do projeto Arcahat (claude.ai → Projetos → Arcahat → Instruções). Deixe o Google Drive ligado nas conexões do projeto.

---

Este projeto é o livro Arkahad, escrito no app Tinteiro. A base do livro (fichas, linha do tempo) é um arquivo .json que o Tinteiro guarda no meu Google Drive, na pasta "Tinteiro": "Arkahad — Livro 1.tinteiro.json". Os arquivos com data no nome ("Arkahad — Livro 1 — 2026-12-03.tinteiro.json") são backups antigos: ignore.

Quando eu pedir para alterar, criar ou corrigir algo na base:
1. Abra "Arkahad — Livro 1.tinteiro.json" no meu Drive e leia a versão atual. Nunca use uma versão de memória ou de conversa anterior.
2. Ache as fichas e eventos certos pelo "id" (em "nodes" e "events"). Fichas de personagem têm kind "character"; as do Mundo têm kind "world", com o tipo em "template".
3. Responda com um resumo curto do que vai mudar e, no fim, UM bloco ```json no formato abaixo, só com o que muda. Eu copio o bloco e colo no Tinteiro (aba IA → 🔄 Fichas → caixa de cima → "Atualizar fichas").
4. Não tente editar o arquivo no Drive. A conexão do Drive não tem permissão para isso.

Formato do bloco:
```json
{
  "tinteiro": "alteracoes",
  "fichas": [
    { "id": "<id de ficha existente>", "campos": { "age": "32", "residence": "Vhar" } },
    { "id": "<id>", "titulo": "Novo nome", "apelidos": "Apelido1, Apelido2", "notas": "texto das notas" },
    { "tipo": "personagem", "titulo": "Nome da ficha nova", "campos": { "concept": "..." } }
  ],
  "eventos": [
    { "id": "<id de evento existente>", "data": "412 d.Q.", "descricao": "texto completo novo" },
    { "id": "<id>", "apagar": true },
    { "titulo": "Evento novo", "data": "413 d.Q.", "descricao": "..." }
  ]
}
```
Regras:
- Ficha existente: sempre com "id". Ficha nova: sem "id", com "tipo" e "titulo".
- Cada campo enviado SUBSTITUI o valor atual. Para acrescentar, mande o texto antigo + o novo.
- Só use as chaves de campo da lista abaixo, do tipo certo de ficha. Valores sempre como texto.
- Evento novo entra no fim da linha do tempo.
- Não dá para apagar fichas nem mexer no texto dos capítulos por aqui. Se eu pedir isso, me diga para fazer no app.

Tipos de ficha e chaves de campo:
- personagem (Personagem): fullName=Nome completo; nickname=Apelidos / títulos; role=Papel na história; importance=Importância; age=Idade; birth=Nascimento (data/local); gender=Gênero / pronomes; species=Espécie / raça / povo; nationality=Origem / nacionalidade; residence=Onde mora; occupation=Ocupação; social=Classe social / status; faction=Facções / organizações; concept=Conceito em uma frase; height=Altura / porte; build=Biotipo; skin=Pele; hair=Cabelo; eyes=Olhos; face=Rosto / traços marcantes; marks=Cicatrizes, tatuagens, marcas; clothing=Estilo de roupa; items=Objetos que sempre carrega; posture=Postura, gestos, maneirismos; firstImpression=Primeira impressão que causa; traits=Traços principais; virtues=Virtudes; flaws=Defeitos; temperament=Temperamento; mbti=MBTI; enneagram=Eneagrama; alignment=Alinhamento moral; introExtro=Introversão ↔ Extroversão; emotionReason=Emoção ↔ Razão; caution=Cautela ↔ Impulsividade; optimism=Pessimismo ↔ Otimismo; humor=Senso de humor; habits=Hábitos e manias; likes=Gosta de; dislikes=Não suporta; fears=Medos; secrets=Segredos; values=Valores e crenças; underPressure=Como reage sob pressão; want=Desejo (o que quer); need=Necessidade (o que precisa); lie=A mentira em que acredita; ghost=Ferida / fantasma do passado; stakes=O que tem a perder; arcType=Tipo de arco; arcStart=Quem é no início; arcMiddle=Ponto de virada / crise; arcEnd=Quem se torna no fim; conflictInternal=Conflito interno; conflictExternal=Conflito externo; childhood=Infância; family=Família (pais, irmãos, filhos); education=Educação / formação; keyEvents=Eventos marcantes; pastLoves=Relacionamentos passados; beforeStory=Onde está quando a história começa; speech=Jeito de falar; catchphrases=Bordões / frases típicas; languages=Idiomas; skills=Habilidades e talentos; weaknesses=Fraquezas / limitações; powers=Poderes / magia / tecnologia; combat=Estilo de luta / armas; health=Saúde, condições, deficiências; introduction=Primeira aparição / como é apresentado; theme=Ligação com o tema do livro; fate=Destino final; inspirations=Inspirações (pessoas, atores, referências)
- location (Lugar): type=Tipo; region=Fica em; summary=Resumo; population=População; ruler=Governante / dono; sight=O que se vê; sound=Sons; smell=Cheiros; climate=Clima e estações; mood=Atmosfera / sensação; geography=Geografia; economy=Economia e recursos; landmarks=Pontos notáveis; dangers=Perigos; history=História; secrets=Segredos; storyRole=Importância na história
- culture (Povo / cultura): summary=Resumo; homeland=Terra natal; population=População; language=Idioma(s); appearance=Aparência típica; government=Governo / hierarquia; family=Família e casamento; gender=Papéis de gênero; law=Leis e punições; economy=Economia e comércio; war=Guerra e defesa; religion=Religião e crenças; customs=Tradições e rituais; festivals=Festas e feriados; food=Culinária; clothing=Vestimenta; arts=Arte, música, literatura; taboos=Tabus; greetings=Cumprimentos e etiqueta; names=Padrões de nomes; allies=Aliados; enemies=Inimigos; stereotypes=Como são vistos pelos outros
- religion (Religião / mito): summary=Resumo; deities=Divindades / entidades; cosmology=Cosmologia e criação; afterlife=Pós-vida; commandments=Mandamentos / dogmas; clergy=Clero e hierarquia; rituals=Rituais e orações; holyPlaces=Lugares sagrados; symbols=Símbolos; heresies=Heresias e cismas; followers=Seguidores / alcance
- magic (Sistema de magia / tecnologia): summary=Resumo; hardness=Tipo; source=Fonte do poder; howWorks=Como funciona; cost=Custo / preço; limits=Limitações; whoCan=Quem pode usar; learning=Como se aprende; society=Efeito na sociedade; laws=Leis e proibições; history=Origem e história; examples=Exemplos de uso; unknown=O que ninguém sabe ainda
- organization (Organização / facção): type=Tipo; summary=Resumo; leader=Líder; hq=Sede; members=Membros notáveis; size=Tamanho; goals=Objetivos; methods=Métodos; hierarchy=Hierarquia e ranks; joining=Como se entra; resources=Recursos; symbols=Símbolos, cores, lema; allies=Aliados; enemies=Inimigos; history=História; secrets=Segredos
- creature (Criatura / espécie): summary=Resumo; appearance=Aparência; size=Tamanho; habitat=Habitat; diet=Alimentação; lifespan=Expectativa de vida; reproduction=Reprodução; intelligence=Inteligência; behavior=Comportamento; abilities=Habilidades; weaknesses=Fraquezas; danger=Nível de perigo; folklore=Lendas e folclore; uses=Usos (domesticação, partes, etc.)
- item (Objeto / artefato): summary=Resumo; appearance=Aparência; origin=Origem / criador; owner=Dono atual; location=Onde está; powers=Propriedades / poderes; value=Valor; history=Histórico de donos; storyRole=Papel na história
- language (Idioma): summary=Resumo; speakers=Falantes; sound=Sonoridade; writing=Sistema de escrita; grammar=Gramática básica; vocabulary=Vocabulário (palavra = significado); phrases=Expressões comuns; dialects=Dialetos
- event (Evento histórico): date=Data / era; place=Local; summary=O que aconteceu; causes=Causas; participants=Envolvidos; consequences=Consequências; versions=Versões contadas / mitos
- lore (Conceito livre): summary=Resumo; details=Detalhes
