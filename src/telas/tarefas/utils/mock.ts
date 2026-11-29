import type { AppTask, TimeSession, Activity, Priority } from "../context/TaskContext";

// Dados de exemplo: ~6 meses de tarefas concluídas (arquivadas), tempo registrado e histórico,
// para os gráficos de produtividade terem o que mostrar. Todos os ids começam com "mock-",
// então dá para removê-los de uma vez (Painel de Produtividade → "Remover dados de exemplo").

export const MOCK_PREFIX = "mock-";
export const isMock = (id: string) => id.startsWith(MOCK_PREFIX);

const POOL: Record<string, [string, string][]> = {
  Faculdade: [
    ["Lista de exercícios de Cálculo", "1h30"], ["Resumo do capítulo de Banco de Dados", "1h"], ["Trabalho em grupo de Engenharia de Software", "2h"],
    ["Revisar slides de Estruturas de Dados", "45m"], ["Entregar relatório de laboratório", "1h"], ["Estudar para a prova de Estatística", "2h"],
    ["Ler artigo para o seminário", "40m"], ["Projeto de Programação Web", "3h"],
  ],
  Trabalho: [
    ["Fechar o relatório semanal de horas", "45m"], ["Responder e-mails pendentes", "30m"], ["Preparar apresentação da sprint", "1h30"],
    ["Revisar código do colega", "1h"], ["Atualizar documentação do projeto", "1h"],
  ],
  Finanças: [
    ["Pagar fatura do cartão", "10m"], ["Conferir extrato do mês", "20m"], ["Separar dinheiro da reserva", "15m"], ["Pagar conta de luz", "10m"],
  ],
  Saúde: [
    ["Treino de peito e tríceps", "1h"], ["Treino de perna", "1h15"], ["Corrida de 5 km", "40m"], ["Consulta no dentista", "1h"], ["Alongamento e mobilidade", "20m"],
  ],
  Pessoal: [
    ["Ler 30 páginas do livro", "45m"], ["Organizar o quarto", "30m"], ["Ligar para a família", "20m"], ["Curso de inglês online", "1h"],
  ],
  Lazer: [["Assistir o filme da semana", "2h"], ["Jogar com os amigos", "1h30"]],
  Manutenção: [["Lavar a moto", "40m"], ["Trocar a lâmpada da cozinha", "15m"], ["Calibrar os pneus", "15m"]],
};
const CATS = Object.keys(POOL);
// Peso de cada categoria no sorteio
const WEIGHT: Record<string, number> = { Faculdade: 5, Trabalho: 3, Finanças: 2, Saúde: 4, Pessoal: 3, Lazer: 1, Manutenção: 1 };

// Gerador pseudoaleatório com semente fixa: o mesmo aparelho sempre gera o mesmo exemplo
function rng(seed: number) {
  return () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
}

const parseMin = (e: string) => {
  const m = e.match(/^(?:(\d+)h)?(\d+)?m?$/);
  return m ? Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0) : 30;
};
const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);

export function buildMock(): { tasks: AppTask[]; sessions: TimeSession[]; history: Activity[] } {
  const r = rng(20261129);
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const totalW = CATS.reduce((s, c) => s + WEIGHT[c], 0);
  const pickCat = () => { let x = r() * totalW; for (const c of CATS) { x -= WEIGHT[c]; if (x <= 0) return c; } return CATS[0]; };

  const tasks: AppTask[] = [];
  const sessions: TimeSession[] = [];
  const history: Activity[] = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  let n = 0;

  for (let back = 182; back >= 1; back--) {
    const day = new Date(today);
    day.setDate(day.getDate() - back);
    const weekend = day.getDay() === 0 || day.getDay() === 6;
    // Ritmo cresce um pouco com o tempo (dá uma curva bonita) e cai no fim de semana
    const trend = 1 + (182 - back) / 182;
    const count = Math.floor(r() * (weekend ? 1.6 : 2.6) * trend);
    for (let i = 0; i < count; i++) {
      const project = pickCat();
      const [title, effort] = pick(POOL[project]);
      const est = parseMin(effort);
      // Horário de conclusão: mais comum de manhã (9h–11h) e no fim da tarde (17h–19h)
      const hour = r() < 0.55 ? 9 + Math.floor(r() * 3) : r() < 0.7 ? 17 + Math.floor(r() * 3) : 13 + Math.floor(r() * 4);
      const done = new Date(day);
      done.setHours(hour, Math.floor(r() * 60));
      const created = new Date(done.getTime() - (1 + Math.floor(r() * 5)) * 864e5);
      // ~15% entregues depois do prazo
      const late = r() < 0.15;
      const due = new Date(done.getTime() + (late ? -(2 + r() * 30) : 1 + r() * 48) * 36e5);
      const priority: Priority = r() < 0.3 ? "Alta" : r() < 0.7 ? "Média" : "Baixa";
      const id = `${MOCK_PREFIX}${++n}`;
      tasks.push({
        id, title, description: "", project, priority, status: "Concluída",
        dueDate: localInput(due), effort, quadrant: priority === "Baixa" ? "Q4" : "Q2", subtasks: [],
        archived: true, createdAt: created.toISOString(), completedAt: done.toISOString(), updatedAt: done.toISOString(), syncPending: false,
      });
      // Tempo real entre 70% e 140% do estimado, terminando na hora da conclusão
      if (r() < 0.8) {
        const real = Math.max(5, Math.round(est * (0.7 + r() * 0.7)));
        sessions.push({ id: `${MOCK_PREFIX}s${n}`, taskId: id, start: new Date(done.getTime() - real * 6e4).toISOString(), end: done.toISOString() });
      }
      history.push({ id: `${MOCK_PREFIX}h${n}c`, at: created.toISOString(), action: "Criou", title });
      if (r() < 0.25) history.push({ id: `${MOCK_PREFIX}h${n}e`, at: new Date(created.getTime() + 36e5).toISOString(), action: "Editou", title });
      history.push({ id: `${MOCK_PREFIX}h${n}d`, at: done.toISOString(), action: "Concluiu", title });
      const arch = done.getTime() + 864e5;
      if (r() < 0.3 && arch < Date.now()) history.push({ id: `${MOCK_PREFIX}h${n}a`, at: new Date(arch).toISOString(), action: "Arquivou", title });
    }
  }
  history.sort((a, b) => b.at.localeCompare(a.at));
  return { tasks, sessions, history };
}
