/**
 * O IRPFM — imposto mínimo da pessoa física, Lei 15.270/2025 — apurado no ano.
 *
 * Morava no IRPFM-2027, como «a conta que só este app faz». Deixou de ser: o
 * IRPF-calc precisa dela para dizer quanto do PGBL volta como imposto mínimo, e
 * duas cópias da mesma conta divergiriam em silêncio — que é a razão de o núcleo
 * existir. O IRPFM-2027 a reexporta de `calc/irpfm`, e quem importava de lá
 * continua importando de lá.
 */
import { parametros, type ParametrosAno } from './params.js'
import { calcINSS, calcIRRF, aplicaReducao } from './tabela.js'
import { aliqMinima } from './aliquota.js'
import { FIELDS } from './fontes.js'
import { apurarDeclaracao, type DeducoesLegais, type ResultadoDeclaracao } from './declaracao.js'

const PADRAO = parametros()

// Tributação exclusiva (13º / adicional de férias): sem a redução do Art. 3º-A.
export function calcExclusivo(v: number, nd: number, par: ParametrosAno = PADRAO): {
  ir: number
  base: number
  inss: number
  aliq: number
} {
  const i = calcINSS(v, par)
  const b = Math.max(0, v - i - par.dependente.mensal * nd)
  const { bruto, aliq } = calcIRRF(b, par)
  return { ir: Math.max(0, bruto), base: b, inss: i, aliq }
}

export interface SalarioAnual {
  irAnual: number
  /** Rendimento bruto de um mês — a base do que vai à declaração de ajuste. */
  rendMensal: number
  inssMensal: number
  baseMensal: number
  aliqNom: number
  irMensal: number
  ir13: number
  base13: number
  inss13: number
  aliq13: number
  irFer: number
  baseFer: number
  inssFer: number
  aliqFer: number
}

// Decompõe o salário/pró-labore anual em mensal + 13º + 1/3 de férias e
// devolve o IRRF anual total já com a redução do Art. 3º-A no mensal.
export function calcSalarioAnual(anual: number, nd: number, par: ParametrosAno = PADRAO): SalarioAnual {
  const vz: SalarioAnual = {
    irAnual: 0, rendMensal: 0, inssMensal: 0, baseMensal: 0, aliqNom: 0, irMensal: 0,
    ir13: 0, base13: 0, inss13: 0, aliq13: 0,
    irFer: 0, baseFer: 0, inssFer: 0, aliqFer: 0,
  }
  if (!anual || anual <= 0) return vz
  const m = anual / (12 + 1 + 1 / 3)
  const i = calcINSS(m, par)
  const b = Math.max(0, m - i - par.dependente.mensal * nd)
  const { bruto, aliq } = calcIRRF(b, par)
  // `m` (rendimento do mês) e não `b` (base): ver aplicaReducao.
  const irM = aplicaReducao(m, bruto, par)
  const d13 = calcExclusivo(m, nd, par)
  const dF = calcExclusivo(m / 3, nd, par)
  return {
    irAnual: irM * 12 + d13.ir + dF.ir,
    rendMensal: m,
    inssMensal: i, baseMensal: b, aliqNom: aliq, irMensal: irM,
    ir13: d13.ir, base13: d13.base, inss13: d13.inss, aliq13: d13.aliq,
    irFer: dF.ir, baseFer: dF.base, inssFer: dF.inss, aliqFer: dF.aliq,
  }
}

/**
 * Folga contra ruído de ponto flutuante nas buscas (limiar, teto).
 *
 * Quem retém exatamente 10% fica com o IRPFM bruto e a dedução colados no teto
 * da alíquota mínima: em teoria empatam, na prática a subtração devolve algo
 * como 1e-9. Sem essa folga, esse ruído era lido como "nasceu imposto" e
 * inventava limiares e tetos que não existem. Um real é irrelevante em imposto
 * e grande demais para qualquer erro de arredondamento.
 */
export const FOLGA_IMPOSTO = 1

/** Meses de salário no ajuste anual: doze e o terço de férias. O 13º fica fora. */
export const MESES_NO_AJUSTE = 12 + 1 / 3

/**
 * INSS do ano que a declaração deduz: onze meses comuns e o mês de férias, que
 * leva o terço junto e por isso pode bater no teto. O do 13º fica de fora — ele
 * já abateu a base da tributação exclusiva.
 */
export function inssNoAjuste(sc: Pick<SalarioAnual, 'rendMensal' | 'inssMensal'>, par: ParametrosAno = PADRAO): number {
  if (sc.rendMensal <= 0) return 0
  return sc.inssMensal * 11 + calcINSS(sc.rendMensal * (4 / 3), par)
}

export interface CalcParams {
  vals: Record<string, number>
  ndep: number
  cdbA: number | null
  red: boolean
  aliqEmp: number
  limR: number
  /**
   * Deduções legais da declaração de ajuste anual.
   *
   * Ausente = nenhuma informada (a previdência oficial ainda é preenchida
   * sozinha a partir do INSS do pró-labore). Elas não entram na base do IRPFM —
   * entram no imposto DEVIDO, que é o que abate o IRPFM.
   */
  deducoes?: Partial<DeducoesLegais>
  /** Parâmetros fiscais do ano-base; o padrão é o ano corrente do app. */
  par?: ParametrosAno
}

export interface CalcResult extends SalarioAnual {
  base: number
  aliqMin: number
  bruto: number
  deducoes: number
  redutor: number
  /** Imposto devido na declaração de ajuste — a primeira parcela da dedução. */
  irpfDevido: number
  /** IR exclusivo ou definitivo já retido — a segunda parcela da dedução. */
  irDefinitivo: number
  /**
   * IRRF e carnê-leão já recolhidos sobre rendimento que vai à declaração.
   *
   * NÃO deduz o IRPFM: é adiantamento do imposto do ajuste, e quem abate é o
   * devido. Fica no resultado para a tela poder dizer isso em vez de o número
   * simplesmente sumir da conta de quem já o via ali.
   */
  irAntecipado: number
  /** A apuração inteira do ajuste, para a tela e para a memória. */
  declaracao: ResultadoDeclaracao
  /** O que ainda há a pagar. Zero quando a retenção já cobriu o mínimo. */
  liquido: number
  /**
   * O que foi retido ALÉM do mínimo devido — volta como restituição na
   * declaração do ano seguinte.
   *
   * Antes isto era o lado negativo de `liquido`, apagado pelo piso em zero.
   * Apagar era errado nos dois sentidos: some um valor que é do contribuinte, e
   * faz "concentrar dividendo acima do gatilho" parecer neutro quando ela custa
   * caixa até a restituição chegar. Quem retém exatamente 10% sobre uma base na
   * rampa fica sempre deste lado.
   */
  aRestituir: number
  aliqEf: number
  cdbAuto: number | null
}

// Cálculo agregado do IRPFM anual.
// Alíquota mínima progressiva (Art. 16-A): 0 até 600k, rampa linear até 10%
// em 1,2M, fixa em 10% acima. FIIs ficam fora da base (isentos).
export function computeIrpfm(p: CalcParams): CalcResult {
  const { vals, ndep, cdbA, red, aliqEmp, limR, par = PADRAO } = p
  const sc = calcSalarioAnual(vals.salario || 0, ndep, par)
  const salIr = (vals.salario_ir || 0) > 0 ? vals.salario_ir : sc.irAnual
  const cdbAuto = cdbA != null ? (vals.cdb || 0) * cdbA : null
  const cdbIr = cdbAuto != null ? cdbAuto : vals.cdb_ir || 0

  const base = FIELDS.filter((f) => f.base).reduce((s, f) => s + (vals[f.key] || 0), 0)

  const aliqMin = aliqMinima(base, par)
  const bruto = base * aliqMin

  // ---- Deduções: o imposto DEVIDO na declaração, mais o retido em definitivo.
  //
  // A lei manda abater "o imposto devido na declaração de ajuste anual" e o que
  // foi retido em definitivo — não a soma das retenções, que era o que ficava
  // aqui. A diferença entre as duas leituras é exatamente o que as deduções
  // legais (previdência, saúde, instrução, dependentes, livro-caixa) fazem, e o
  // que o desconto simplificado faz em renda alta.
  //
  // Só o 13º é DEFINITIVO: tributado exclusivamente na fonte, não passa pelo
  // ajuste. As férias com o terço têm o IR calculado à parte no mês, mas são
  // rendimento tributável na declaração — o IR delas é antecipação, como o do
  // salário. Tratá-las como exclusivas tirava o terço da base do ajuste, do teto
  // do PGBL e do desconto simplificado.
  const rendimentosNaDeclaracao = FIELDS.filter((f) => f.naDeclaracao).reduce(
    (s, f) => s + (f.key === 'salario' ? sc.rendMensal * MESES_NO_AJUSTE : vals[f.key] || 0),
    0,
  )
  const declaracao = apurarDeclaracao({
    rendimentos: rendimentosNaDeclaracao,
    // A previdência oficial o app já conhece quando calcula o IRRF do
    // pró-labore; informada à mão, a informada manda.
    deducoes: { ...p.deducoes, previdenciaOficial: p.deducoes?.previdenciaOficial ?? inssNoAjuste(sc, par) },
    ndep,
    par,
  })
  // Imposto pago no exterior é COMPENSADO contra o imposto devido aqui sobre a
  // mesma renda — não é uma dedução paralela do IRPFM.
  const irpfDevido = Math.max(0, declaracao.devido - (vals.exterior_ir || 0))

  const irDefinitivo =
    sc.ir13 +
    FIELDS.filter((f) => f.ir && !f.naDeclaracao).reduce(
      (s, f) => s + (f.key === 'cdb' ? cdbIr : vals[f.ir as string] || 0),
      0,
    )

  const irAntecipado = salIr - sc.ir13 + (vals.aluguel_ir || 0)
  const deducoes = irpfDevido + irDefinitivo

  let redutor = 0
  if (red && aliqMin > 0) {
    const soma = aliqMin + aliqEmp / 100
    if (soma > limR) redutor = (soma - limR) * (vals.divBR || 0)
  }

  // Uma subtração só, lida dos dois lados: positivo é o que falta pagar,
  // negativo é o que sobrou de retenção. `liquido + (−aRestituir)` reconstrói o
  // saldo — é essa conservação que o teste trava.
  const saldo = bruto - deducoes - redutor
  const liquido = Math.max(0, saldo)
  const aRestituir = Math.max(0, -saldo)
  return {
    base, aliqMin, bruto, deducoes, redutor, liquido, aRestituir,
    irpfDevido, irDefinitivo, irAntecipado: Math.max(0, irAntecipado), declaracao,
    aliqEf: base > 0 ? liquido / base : 0,
    cdbAuto, ...sc,
  }
}
