/**
 * Quanto aportar no PGBL — contando o imposto mínimo.
 *
 * Fora daqui, a conta do PGBL é simples: ele derruba o imposto DEVIDO na
 * declaração. Mas esse devido é justamente o que a Lei 15.270/2025 manda abater
 * do IRPFM. Quem está acima de R$ 600 mil e paga pouco na declaração (renda
 * concentrada em dividendo, por exemplo) vê o PGBL baixar o IRPF e o IRPFM subir
 * na mesma medida: a economia some. Por isso o simulador compara a CARGA
 * inteira — IRPF devido, retido em definitivo e IRPFM — e não só o IRPF.
 *
 * Nenhuma regra nova: as duas apurações são `computeIrpfm`, a mesma da tela,
 * com e sem o aporte.
 */
import { parametros } from './params.js'
import { computeIrpfm, type CalcParams, type CalcResult } from './irpfm.js'

export interface ResultadoPgbl {
  /** Rendimentos tributáveis da declaração — sobre eles incide o teto. */
  rendimentos: number
  teto: number
  jaAportado: number
  /** O que ainda dá para aportar com dedução. */
  falta: number
  atual: CalcResult
  comTeto: CalcResult
  /** Quanto o IRPF devido cai com o aporte que falta. */
  economiaIrpf: number
  /** Quanto o IRPFM a pagar sobe (ou a restituição dele cai) por causa disso. */
  voltaNoMinimo: number
  /** O que sobra de fato: economiaIrpf − voltaNoMinimo. */
  economia: number
  /** Economia líquida por real aportado. */
  retorno: number
  /**
   * O primeiro real de aporte que reduz a carga. Abaixo disso o aporte some no
   * desconto simplificado. Zero quando qualquer aporte já ajuda, ou nenhum ajuda.
   */
  aporteMinimoUtil: number
}

/**
 * Carga total do ano: o devido na declaração, o retido em definitivo e o IRPFM
 * a pagar, menos o que volta de restituição.
 *
 * A restituição é limitada ao IRRF de dividendos: é o único crédito retido que
 * pode passar do mínimo e voltar. Sem o limite, uma queda no IRPF devido virava
 * restituição maior sem ninguém ter retido nada a mais.
 */
export function cargaTotal(r: CalcResult, vals: Record<string, number>): number {
  const devolve = Math.min(r.aRestituir, Math.max(0, vals.divBR_ir || 0))
  return r.irpfDevido + r.irDefinitivo + r.liquido - devolve
}

export function simularPgbl(p: CalcParams): ResultadoPgbl {
  const atual = computeIrpfm(p)
  const rendimentos = atual.declaracao.rendimentos
  const fracao = (p.par ?? parametros()).declaracao.previdenciaPrivadaFracao
  const teto = rendimentos * fracao
  const jaAportado = Math.max(0, p.deducoes?.previdenciaPrivada || 0)
  const falta = Math.max(0, teto - jaAportado)

  const com = (pgbl: number) => computeIrpfm({ ...p, deducoes: { ...p.deducoes, previdenciaPrivada: pgbl } })
  const comTeto = com(Math.max(teto, jaAportado))

  const cargaAtual = cargaTotal(atual, p.vals)
  const cargaCom = cargaTotal(comTeto, p.vals)
  const economiaIrpf = Math.max(0, atual.irpfDevido - comTeto.irpfDevido)
  const economia = Math.max(0, cargaAtual - cargaCom)
  const voltaNoMinimo = Math.max(0, economiaIrpf - economia)

  // A carga não sobe com o aporte; a busca binária acha o primeiro real que a
  // derruba. Só faz diferença quando o simplificado começa na frente.
  let aporteMinimoUtil = 0
  const reduz = (x: number) => cargaTotal(com(jaAportado + x), p.vals) < cargaAtual - 0.01
  if (economia >= 1 && !reduz(1)) {
    let lo = 0
    let hi = falta
    for (let i = 0; i < 40 && hi - lo > 0.5; i++) {
      const meio = (lo + hi) / 2
      if (reduz(meio)) hi = meio
      else lo = meio
    }
    aporteMinimoUtil = Math.ceil(hi)
  }

  return {
    rendimentos,
    teto,
    jaAportado,
    falta,
    atual,
    comTeto,
    economiaIrpf,
    voltaNoMinimo,
    economia,
    retorno: falta > 0 ? economia / falta : 0,
    aporteMinimoUtil,
  }
}
