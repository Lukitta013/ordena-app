# Ordena

Aplicativo Android de gerenciamento **pessoal** de tarefas. Ele organiza o que você precisa fazer por prioridade e prazo (matriz de Eisenhower), por categoria (Faculdade, Trabalho, Finanças, Saúde, Pessoal, Lazer, Manutenção, Projetos) e por dia na agenda. As tarefas ficam salvas no próprio aparelho.

Autor: Lucas Inácio de Carvalho

## O que dá para fazer

- **Tarefas (CRUD completo):** criar, ver, editar, concluir/reabrir e excluir (com opção de desfazer). Cada tarefa tem título, descrição, prazo, prioridade, status, categoria e esforço estimado. O prazo não aceita data ou horário que já passou.
- **Subtarefas aninhadas:** vários níveis, com o progresso da tarefa principal calculado automaticamente.
- **Matriz de Eisenhower:** cada tarefa cai em um quadrante (Fazer Agora, Agendar, Interrupções, Baixo Impacto) conforme a prioridade e a proximidade do prazo. Dentro do quadrante, atrasadas vêm primeiro, depois o prazo mais próximo e o menor esforço.
- **Tags, busca e filtros:** tags nas tarefas, busca por título e filtros combinados por categoria, prioridade e tag, além de uma nota rápida que vira tarefa.
- **Projetos:** criar, editar e excluir categorias (nome, descrição, cor e datas) e personalizar os status das tarefas com cores próprias. Tocar numa categoria mostra as tarefas dela.
- **Dependências:** uma tarefa pode depender de outras e fica bloqueada até elas serem concluídas.
- **Duplicar e modelos:** duplicar uma tarefa com as subtarefas, salvar como modelo e criar tarefas novas a partir do modelo.
- **Anotações e anexos:** anotações com data, arquivos, fotos da câmera e áudios gravados dentro da tarefa.
- **Repetição:** rotinas diárias, em dias úteis, semanais ou mensais; concluir cria a próxima, e a agenda mostra todas as ocorrências futuras.
- **Alertas de prazo:** notificações 1 dia, 2 horas e 30 minutos antes, "vence hoje" de manhã, aviso 1 hora depois do prazo e um resumo diário; a notificação tem os botões Concluir e Adiar 1 dia, e tocar nela abre a tarefa.
- **Arquivo, histórico e busca:** arquivar sem apagar, histórico das ações e busca que aceita erros de digitação.
- **E-mail → tarefa:** colar um e-mail cria a tarefa com título e prazo.
- **Mapa:** aba com as tarefas que têm local, sua posição e o raio de cada aviso. Tocar no mapa ou buscar um endereço cria uma tarefa com lembrete naquele lugar; cada tarefa tem rota no Google Maps.
- **Lembrete por local:** marca um lugar na tarefa e avisa quando você chega perto, mesmo com o app fechado (geofencing do Android).
- **Calendário:** sincroniza as tarefas em aberto com o calendário do Android (e com o Google Calendar pela conta Google do aparelho) e transforma eventos do calendário em tarefas.
- **Agenda:** calendário mensal com setas para voltar e avançar o mês; os dias com tarefa (e com ocorrências das rotinas) ficam marcados e tocar num dia lista as tarefas com prazo nele; tocar numa tarefa abre o detalhe.
- **Perfil:** foto de perfil pela câmera ou galeria, nome e e-mail editáveis em Ajustes.
- **Análises:** números de concluídas, em aberto e atrasadas e o fechamento do dia, calculados a partir das suas tarefas. Os alertas de prazo ficam na Agenda.
- **Produtividade:** gráficos de 7 dias, 30 dias, 3 meses ou 6 meses; tocar numa coluna lista as tarefas e os horários. Comparativo com o período anterior, horário de pico, mapa de calor de 6 meses, concluídas por categoria e projeção da data de conclusão pelo seu ritmo.
- **Tempo e estimativas:** cronômetro em cada tarefa, esforço estimado editável no cronômetro, notificação quando o tempo estimado acaba e calibração das estimativas pelo tempo real.
- **Bem-estar:** carga do dia comparada à sua capacidade, sugestão do que adiar, pausas guiadas e histórico de 1, 3 ou 6 meses.
- **Metas e automações:** metas diárias ou semanais com tipo e ícone (saúde, esporte, foco, leitura, estudo, finanças, sono, hidratação) e sequência, e regras "se-então" que agem sozinhas ao criar, concluir ou atrasar uma tarefa.
- **Dados de exemplo:** o app traz 6 meses de tarefas concluídas, tempo registrado e histórico de exemplo, para os gráficos terem o que mostrar.

## Tecnologias

React 19, TypeScript, Vite, Tailwind CSS v4 e Capacitor (Android). Os dados ficam no armazenamento local do aparelho; os arquivos anexados ficam no IndexedDB do app.

O mapa usa Leaflet com o mapa do OpenStreetMap (sem chave de API) e a busca de endereços do Nominatim; precisa de internet.

Plugins do Capacitor: `@capacitor/camera` (foto de perfil), `@capacitor/geolocation` e `@capacitor/local-notifications` (lembrete por local), `@ebarooni/capacitor-calendar` (calendário do Android), `@capacitor/filesystem` e `@capacitor/share` (abrir anexos). O geofencing com o app fechado é um plugin nativo do próprio app (`android/app/src/main/java/com/interactive/app/geofence`), com o Google Play Services Location. O `AndroidManifest.xml` declara as permissões de localização (inclusive em segundo plano), notificações, calendário, câmera e microfone; o Android pede cada uma na primeira vez que o recurso é usado.

## Como rodar

```bash
npm install
npm run dev              # abre no navegador para desenvolvimento
npm run build            # gera a versão final em dist/
npx cap sync android     # copia a versão final para o projeto Android
```

Depois do `cap sync`, abra a pasta `android/` no Android Studio e rode no emulador ou no celular.

## Primeira entrega: Projetos e Agenda

A primeira entrega (Sprint 1, AV1) apresenta as telas de **Projetos** e **Agenda**, junto com as tarefas que elas usam:

- **Projetos:** criar, editar e excluir categorias (nome, descrição, cor e datas), personalizar os status das tarefas e tocar numa categoria para ver as tarefas dela.
- **Agenda:** calendário mensal com setas para trocar de mês, dias com tarefa marcados e a lista de tarefas do dia tocado.
- **Tarefas:** CRUD completo, subtarefas, matriz de Eisenhower, tags, filtros e nota rápida.

User stories desta entrega:

| ID | História | Estado | No app |
|----|----------|--------|--------|
| US01 | Criar tarefas estruturadas (título, descrição, prazo, prioridade, esforço) com uso offline | ✅ Implementado | CRUD completo, salvo no aparelho. |
| US02 | Subtarefas em vários níveis com progresso automático | ✅ Implementado | Subtarefas aninhadas com prazo próprio e barra de progresso. |
| US03 | Lista ordenada por matriz de Eisenhower | ✅ Implementado | Quadrantes por prioridade e prazo; dentro de cada um, atrasadas primeiro, depois prazo mais próximo e menor esforço. |
| US04 | Projetos temáticos com cor e status personalizados | ✅ Implementado | Criar, editar e excluir categorias com nome, descrição, cor e datas de início e fim. Status personalizados com cor: criar, renomear e excluir (Pendente e Concluída são fixos). |
| US05 | Tags, filtros combinados e anotações rápidas | ✅ Implementado | Tags nas tarefas, filtros combinados (categoria, prioridade e tag) junto com a busca, e nota rápida que vira tarefa. |

## Product Backlog

O backlog por entrega, como no documento do produto: Sprint 1 (AV1, 30%), Sprint 2 (AV2, 20%) e Sprint 3 (AV3, 50%).

**Legenda**
- ✅ **Implementado:** funciona de verdade com as suas tarefas.
- 🟡 **Parcial:** a parte principal funciona; o restante ainda não.
- 🖼️ **Demonstração:** existe uma tela mostrando a ideia, com dados de exemplo.
- ⏳ **Não iniciado:** ainda não tem nada no app.

### Sprint 1 — AV1

| ID | História | Estado | No app |
|----|----------|--------|--------|
| US01 | Criar tarefas estruturadas (título, descrição, prazo, prioridade, esforço) com uso offline | ✅ Implementado | CRUD completo, salvo no aparelho. |
| US02 | Subtarefas em vários níveis com progresso automático | ✅ Implementado | Subtarefas aninhadas com prazo próprio e barra de progresso. |
| US03 | Lista ordenada por matriz de Eisenhower | ✅ Implementado | Quadrantes por prioridade e prazo; dentro de cada um, atrasadas primeiro, depois prazo mais próximo e menor esforço. |
| US04 | Projetos temáticos com cor e status personalizados | ✅ Implementado | Criar, editar e excluir categorias com nome, descrição, cor e datas de início e fim. Status personalizados com cor: criar, renomear e excluir (Pendente e Concluída são fixos). |
| US05 | Tags, filtros combinados e anotações rápidas | ✅ Implementado | Tags nas tarefas, filtros combinados (categoria, prioridade e tag) junto com a busca, e nota rápida que vira tarefa. |

### Sprint 2 — AV2

| ID | História | Estado | No app |
|----|----------|--------|--------|
| US06 | Lembretes por localização (GPS/geofencing) | ✅ Implementado | No detalhe da tarefa, "Lembrete por local" marca o lugar atual pelo GPS com raio de 100, 200 ou 500 m (ou pelo Mapa). O app registra uma cerca (geofence) no Android para cada tarefa aberta com local: ao chegar perto chega uma notificação mesmo com o app fechado, e tocar nela abre a tarefa. As cercas são refeitas depois de reiniciar o celular. Para isso, a localização precisa estar em "Permitir o tempo todo" (Agenda › Lembretes por Local tem o botão); com o app aberto, o aviso também aparece na tela. A mesma tela lista as tarefas com local e a distância. |
| US07 | Dependências entre tarefas | ✅ Implementado | No detalhe da tarefa, "Depende de" liga tarefas que precisam vir antes (sem permitir ciclos). A tarefa fica bloqueada (cadeado no cartão) e não pode ser concluída até as dependências estarem concluídas; o detalhe mostra o que ela libera. |
| US08 | Duplicar tarefas e salvar modelos | ✅ Implementado | Duplicar e "Salvar como modelo" no detalhe da tarefa e em Projetos › Duplicação e Modelos. O modelo guarda título, descrição, categoria, prioridade, esforço, tags, subtarefas, anotações e local; "Usar" cria a tarefa na hora e a tela Nova Tarefa permite começar de um modelo. |
| US09 | Sincronizar com Google Calendar e calendário do Android | ✅ Implementado | Agenda › Integrações liga a sincronização com o calendário do Android: cada tarefa aberta vira um evento no prazo (com a duração do esforço e aviso 30 min antes), atualizado ao editar e removido ao concluir, arquivar ou excluir. Escolhendo um calendário da conta Google, os eventos aparecem no Google Calendar. No caminho de volta, "Trazer eventos do calendário" lista os eventos dos próximos 30 dias e transforma o escolhido em tarefa. "Adicionar ao calendário" no detalhe da tarefa cria um evento avulso. |
| US10 | Anotações e anexos nas tarefas (imagem, documento, áudio) | ✅ Implementado | No detalhe da tarefa: anotações com data e hora, e anexos de arquivo (imagem, PDF, documentos, planilhas), foto pela câmera e áudio gravado no app (até 25 MB cada). Os arquivos ficam no aparelho; tocar abre no app adequado. |
| US11 | Alertas progressivos de prazo e resumo diário | ✅ Implementado | Agenda › Alertas de Prazo (ligado por padrão) agenda as notificações do Android: cada tarefa aberta avisa 1 dia, 2 horas e 30 minutos antes, na hora do prazo, "vence hoje" de manhã e 1 hora depois do prazo, mesmo com o app fechado. Tocar no aviso abre a tarefa no detalhe; os botões Concluir e Adiar 1 dia resolvem sem abrir o app. Tocar numa tarefa da lista também abre o detalhe. O resumo diário (hora escolhida) diz quantas vencem hoje, quantas estão atrasadas e quantas estão em aberto. A régua mostra a urgência de cada tarefa. |
| US12 | Histórico de atividades, arquivamento e busca tolerante a erros | ✅ Implementado | A busca da lista e a de Agenda › Busca e Auditoria ignoram acentos e aceitam erros de digitação ("relatrio" acha "relatório"); a segunda procura também em descrição, tags, anotações e arquivadas. Arquivar (no detalhe da tarefa ou "Arquivar concluídas") tira a tarefa da lista sem apagar; dá para desarquivar. O histórico registra criar, editar, concluir, reabrir, arquivar, duplicar e excluir. |
| US13 | Tarefas recorrentes e tarefas criadas a partir de e-mails | ✅ Implementado | No detalhe da tarefa, "Repetir" (diária, dias úteis, semanal ou mensal, para sempre ou N vezes): concluir cria a próxima ocorrência com as subtarefas zeradas. Agenda › Tarefas Recorrentes cria rotinas direto (nome, frequência, horário, categoria e esforço), pausa e retoma, mostra as próximas datas e a constância (vezes feita e % no prazo); o calendário da Agenda marca todas as ocorrências futuras. A mesma tela tem "Transformar e-mail em tarefa": colar o e-mail usa o assunto como título e acha o prazo no texto ("até sexta às 23h59", "15/12", "amanhã"). |

### Sprint 3 — AV3

| ID | História | Estado | No app |
|----|----------|--------|--------|
| US15 | Gráficos e relatórios de produtividade | ✅ Implementado | Análises › Painel de Produtividade: concluídas e atrasadas e horas registradas em 7 dias, 30 dias, 3 meses ou 6 meses; passar o mouse mostra um resumo e tocar na coluna lista as tarefas com data e horário. Também tem horário de pico, mapa de calor dos últimos 6 meses, concluídas por categoria e comparativo desta semana e deste mês com os anteriores. O relatório PDF traz o mesmo comparativo. |
| US16 | Registrar tempo gasto e calibrar estimativas | ✅ Implementado | Cronômetro no detalhe da tarefa (iniciar, pausar, +15m/+30m) e em Análises › Tempo e Estimativas, que continua contando com o app fechado. O estimado vem do esforço da tarefa e pode ser editado ali; quando o tempo estimado acaba, chega uma notificação. Pelas tarefas concluídas com tempo registrado, o app mostra a precisão das estimativas, quantas vezes o real costuma passar do estimado (geral e por categoria) e sugere uma estimativa calibrada para a tarefa, com índice de complexidade e lista dos registros. Concluir a tarefa para o cronômetro. |
| US17 | Cronograma (Gantt) das tarefas | ✅ Implementado | Projetos › Cronograma Gantt mostra as tarefas em aberto como barras de quando podem começar (hoje ou depois das dependências) até o prazo, com filtro por categoria, cadeado nas que esperam outra tarefa e contorno vermelho nas atrasadas. Tocar na barra abre a tarefa. |
| US18 | Projeção da data de conclusão | ✅ Implementado | Projetos › Projeções calcula o ritmo pelas tarefas concluídas nos últimos 14 dias e prevê quando as abertas acabam, com burndown (real e previsto), horas de esforço restantes e previsão por categoria comparada com a data de fim dela (ou o último prazo), avisando quantos dias vai atrasar. |
| US22 | Sugestão de pausas e alerta de sobrecarga do dia | ✅ Implementado | Análises › Bem-estar e Carga Diária soma o esforço do que vence hoje (e das atrasadas) contra a capacidade diária escolhida, sugere quais tarefas adiar para amanhã quando passa do limite e mostra a carga dos próximos 7 dias. Com 50 min seguidos de cronômetro (ou a capacidade do dia atingida), sugere uma pausa de 5, 10 ou 15 min com contagem e notificação no fim. O histórico de 1, 3 ou 6 meses compara as horas e tarefas de cada dia ou semana com a capacidade. |
| US23 | Backup na nuvem e exportação em PDF | ✅ Implementado | Ajustes › Backup e Exportação gera um arquivo de backup (tarefas, categorias, status, modelos, histórico, tempo registrado, metas e automações) que o Android oferece para salvar no Google Drive ou onde quiser, e restaura a partir dele. "Exportar relatório PDF" gera um PDF com resumo, comparativo de produtividade, atrasadas, tarefas em aberto por categoria e concluídas na semana. Anexos não entram no backup. |
| US24 | Metas pessoais diárias | ✅ Implementado | Análises › Metas Pessoais: criar e excluir metas com tipo e ícone (saúde, esporte, foco, leitura, estudo, finanças, sono, hidratação, outros) e nome opcional, de tarefas concluídas ou horas de foco, por dia ou por semana, de todas as categorias ou de uma só. Cada meta mostra o progresso atual, os últimos 7 dias (ou semanas) e a sequência em que foi batida. |
| US26 | Automações com regras "se-então" | ✅ Implementado | Ajustes › Automações: regras com gatilho (ao criar, ao concluir, quando atrasar), condição opcional de categoria e tag, e ação (mudar prioridade, mudar status, mover de categoria, adicionar tag). Ligar, desligar, criar e excluir regras; as execuções ficam no histórico. "Quando atrasar" é conferido ao abrir o app e a cada minuto com ele aberto, uma vez por tarefa. |
| US27 | Fechamento diário, plano do dia seguinte e checkpoints | ✅ Implementado | Análises › Fechamento Diário: o que foi concluído e as horas registradas hoje, plano de amanhã com a carga comparada à capacidade, atrasadas com "Para amanhã", a tarefa mais rápida com "Iniciar agora" (liga o cronômetro) e checkpoints de 25/50/75/100% das subtarefas distribuídos entre a criação e o prazo, mostrando se a tarefa está em dia. |
