import { describe, expect, it } from 'vitest';
import {
  calculateAccountBalances,
  calculateAvailableBalance,
  financeMonthDate,
  getOpenValue,
  getPaidValue,
  summarizeFinance,
} from './finance-calc';

describe('finance-calc — mês civil do gráfico', () => {
  it('preserva dezembro de 2026 no fuso brasileiro e na virada do ano', () => {
    const december = financeMonthDate('2026-12');
    expect(december.getFullYear()).toBe(2026);
    expect(december.getMonth()).toBe(11);
    expect(december.getDate()).toBe(1);
    const january = financeMonthDate('2027-01');
    expect(january.getFullYear()).toBe(2027);
    expect(january.getMonth()).toBe(0);
  });
});

describe('finance-calc — pagamentos parciais e saldos reais', () => {
  it('conta apenas valor_recebido nas entradas e saldo_aberto no a receber', () => {
    const summary = summarizeFinance(
      [
        {
          type: 'income',
          amount: 5000,
          valor_original: 5000,
          valor_recebido: 1500,
          saldo_aberto: 3500,
          status: 'parcial',
          date: '2026-11-10',
          due_date: '2026-11-05',
        },
      ],
      '2026-11-20',
    );

    expect(summary.income).toBe(1500);
    expect(summary.receivable).toBe(3500);
    expect(summary.overdueCount).toBe(1);
    expect(summary.overdueAmount).toBe(3500);
  });

  it('considera pagamentos parciais no saldo disponível e por conta', () => {
    const txs = [
      {
        type: 'income',
        amount: 2200,
        valor_original: 2200,
        valor_recebido: 1230,
        saldo_aberto: 970,
        status: 'parcial',
        bank_account_id: 'acc-1',
      },
    ];
    const accounts = [{ id: 'acc-1', initial_balance: 1000 }];

    expect(calculateAvailableBalance(txs, accounts)).toBe(2230);
    expect(calculateAccountBalances(txs, accounts)).toEqual({ 'acc-1': 2230 });
  });

  it('considera valor cheio quando status é paid e zera cancelados', () => {
    expect(
      getPaidValue({ type: 'income', amount: 7922.37, valor_recebido: 3961, status: 'paid' }).toNumber(),
    ).toBe(7922.37);
    expect(
      getOpenValue({ type: 'income', amount: 1000, status: 'cancelled' }).toNumber(),
    ).toBe(0);
  });
});

describe('resumo das contas em aberto', () => {
  it('mostra apenas saldo restante a pagar e recebido parcial separadamente', () => {
    const result = summarizeFinance([
      { type: 'expense', amount: 1000, status: 'parcial', valor_recebido: 250, saldo_aberto: 750, due_date: '2026-12-01' },
      { type: 'income', amount: 2000, status: 'parcial', valor_recebido: 500, saldo_aberto: 1500 },
      { type: 'expense', amount: 300, status: 'paid' },
      { type: 'income', amount: 9000, status: 'cancelled' },
    ], '2026-12-14');
    expect(result.payable).toBe(750);
    expect(result.receivable).toBe(1500);
    expect(result.expense).toBe(550);
    expect(result.income).toBe(500);
    expect(result.overdueAmount).toBe(750);
  });
});
