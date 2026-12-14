import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { motion } from 'framer-motion';
import { useSearchParams } from 'react-router-dom';
import {
  DollarSign, TrendingUp, TrendingDown, ArrowUpRight, ArrowDownRight,
  Plus, Search, Trash2, Building2, ArrowRightLeft, AlertTriangle, FileBarChart,
  Receipt, Wallet, PieChart as PieChartIcon, BarChart3, ChevronLeft,
  CreditCard, Clock, CheckCircle2, X, Pencil, Milestone, Users, Sparkles,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, BarChart, Bar, Legend,
  PieChart, Pie, Cell,
} from 'recharts';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { toast } from 'sonner';
import { formatBRL } from '@/lib/format';
import { CurrencyInput } from '@/components/CurrencyInput';
import { TransactionDialog } from '@/components/finance/TransactionDialog';
import MilestoneReceivables from '@/components/finance/MilestoneReceivables';
import BudgetReceiptsHistory from '@/components/finance/BudgetReceiptsHistory';
import ReceivableDetailDialog from '@/components/finance/ReceivableDetailDialog';
import PartialPaymentDialog from '@/components/finance/PartialPaymentDialog';
import CollaboratorTab from '@/components/finance/CollaboratorTab';
import FinancialAdvisor from '@/components/finance/FinancialAdvisor';
import { useFinancialInsights, computeFinancialMetrics } from '@/hooks/useFinancialInsights';
import { FinancialCategoryOption, getCategoryLabel, mergeFinancialCategories, isFixedExpense } from '@/lib/financial';
import { calculateAccountBalances, calculateAvailableBalance, financeMonthDate, getOpenValue, getPaidValue, summarizeFinance } from '@/lib/finance-calc';
import ErrorBoundary from '@/components/ErrorBoundary';
import CashFlowForecast from '@/components/finance/CashFlowForecast';
import ProjectProfitability from '@/components/finance/ProjectProfitability';
import FinanceTour, { useFinanceTour, type TourStep } from '@/components/finance/FinanceTour';
import { HelpCircle } from 'lucide-react';
import FinancialReportDialog from '@/components/finance/FinancialReportDialog';
import { useNavSide } from '@/hooks/useNavSide';
import { useCurrentCompany } from '@/hooks/useCurrentCompany';
import { usePermissions } from '@/hooks/usePermissions';

interface Transaction {
  id: string; type: string; category: string; subcategory: string | null;
  description: string; amount: number; date: string; due_date: string | null;
  paid_date: string | null; status: string; is_fixed: boolean;
  payment_method: string | null; recurrence: string; notes: string | null;
  client_id: string | null; budget_id: string | null;
  bank_account_id: string | null; order_number: string | null;
  valor_original?: number | null;
  valor_recebido?: number | null;
  saldo_aberto?: number | null;
}

interface Client { id: string; name: string; }
interface BankAccount {
  id: string; name: string; bank_name: string | null; account_type: string;
  current_balance: number; color: string; is_main: boolean;
  agency: string | null; account_number: string | null; initial_balance: number;
}
interface BankTransfer { from_account_id: string; to_account_id: string; amount: number; date?: string | null; }

type PeriodFilterMode = 'month' | 'year' | 'custom';

function getMonthOptions() {
  return Array.from({ length: 12 }, (_, index) => ({
    value: String(index + 1).padStart(2, '0'),
    label: new Date(2026, index, 1).toLocaleDateString('pt-BR', { month: 'long' }),
  }));
}

function getYearOptions(currentYear: number) {
  return Array.from({ length: 5 }, (_, index) => String(currentYear - 2 + index));
}

function getMonthRange(year: string, month: string) {
  const start = `${year}-${month}-01`;
  const end = new Date(Number(year), Number(month), 0).toISOString().slice(0, 10);
  return { start, end };
}

function isDateWithinRange(value: string | null | undefined, start: string, end: string) {
  if (!value) return false;
  return value >= start && value <= end;
}

const statusConfig: Record<string, { label: string; className: string }> = {
  pending: { label: 'Pendente', className: 'bg-warning/10 text-warning' },
  parcial: { label: 'Parcial', className: 'bg-info/10 text-info' },
  paid: { label: 'Pago', className: 'bg-success/10 text-success' },
  overdue: { label: 'Vencido', className: 'bg-destructive/10 text-destructive' },
  cancelled: { label: 'Cancelado', className: 'bg-muted text-muted-foreground' },
};

const EXPENSE_COLORS = ['hsl(28, 85%, 56%)', 'hsl(0, 72%, 51%)', 'hsl(38, 92%, 50%)', 'hsl(210, 80%, 52%)', 'hsl(152, 60%, 42%)', 'hsl(280, 60%, 50%)', 'hsl(220, 16%, 65%)'];

const containerVariants = { hidden: { opacity: 0 }, visible: { opacity: 1, transition: { staggerChildren: 0.06 } } };
const itemVariants = { hidden: { opacity: 0, y: 12 }, visible: { opacity: 1, y: 0 } };

type Section = 'home' | 'fluxo' | 'obras' | 'lancamentos' | 'dre' | 'despesas' | 'vencer' | 'recebidos' | 'relatorio' | 'contas' | 'marcos' | 'colaboradores';

export default function FinancePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const accountsView = searchParams.get('contasView') === 'historico' ? 'historico' : 'aberto';
  const tour = useFinanceTour();
  const { user } = useAuth();
  const { company } = useCurrentCompany();
  const { can } = usePermissions();
  const canCreate = can('finance.create');
  const canEdit = can('finance.edit');
  const canDelete = can('finance.delete');
  const [finSide, setFinSide] = useNavSide('finance');
  const [reportOpen, setReportOpen] = useState(false);
  const pageRef = useRef<HTMLDivElement>(null);
  const today = new Date().toISOString().slice(0, 10);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [bankTransfers, setBankTransfers] = useState<BankTransfer[]>([]);
  const [budgetsList, setBudgetsList] = useState<{ id: string; project_name: string | null; code: string; client_id: string | null }[]>([]);
  const [pendingWorkLogsTotal, setPendingWorkLogsTotal] = useState(0);
  const [customCategories, setCustomCategories] = useState<FinancialCategoryOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [bankDialogOpen, setBankDialogOpen] = useState(false);
  const [transferDialogOpen, setTransferDialogOpen] = useState(false);
  const [activeSection, setActiveSection] = useState<Section>('home');
  const [filterType, setFilterType] = useState<string>('all');
  const [filterClient, setFilterClient] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [periodMode, setPeriodMode] = useState<PeriodFilterMode>('month');
  const [selectedMonth, setSelectedMonth] = useState(today.slice(5, 7));
  const [selectedYear, setSelectedYear] = useState(today.slice(0, 4));
  const [customStart, setCustomStart] = useState(`${today.slice(0, 7)}-01`);
  const [customEnd, setCustomEnd] = useState(today);
  const [bankForm, setBankForm] = useState({ name: '', bank_name: '', account_type: 'corrente', agency: '', account_number: '', initial_balance: 0, current_balance: 0, color: '#3B82F6' });
  const [editingBankId, setEditingBankId] = useState<string | null>(null);
  const [transferForm, setTransferForm] = useState({ from_account_id: '', to_account_id: '', amount: 0, description: '', date: new Date().toISOString().slice(0, 10) });
  
  // Edit transaction state - uses full TransactionDialog
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
  const [detailTx, setDetailTx] = useState<Transaction | null>(null);
  const [paymentTx, setPaymentTx] = useState<Transaction | null>(null);
  const [paymentMode, setPaymentMode] = useState<'full' | 'custom'>('full');
  const [actionTx, setActionTx] = useState<Transaction | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const fetchAll = useCallback(async () => {
    if (!user) return;

    const [txRes, clientsRes, banksRes, transfersRes, budgetsRes, logsRes] = await Promise.all([
      supabase.from('financial_transactions').select('*').order('date', { ascending: false }),
      supabase.from('clients').select('id, name').order('name'),
      supabase.from('bank_accounts').select('*').order('is_main', { ascending: false }),
      supabase.from('bank_transfers').select('from_account_id, to_account_id, amount, date'),
      supabase.from('budgets').select('id, project_name, code, client_id').order('created_at', { ascending: false }),
      supabase.from('collaborator_work_logs' as any).select('status, total_amount').eq('status', 'pending'),
    ]);

    if (txRes.data) setTransactions(txRes.data as Transaction[]);
    if (clientsRes.data) setClients(clientsRes.data);
    if (banksRes.data) setBankAccounts(banksRes.data as BankAccount[]);
    if (transfersRes.data) setBankTransfers(transfersRes.data as BankTransfer[]);
    if (budgetsRes.data) setBudgetsList(budgetsRes.data as any);
    if (logsRes.data) {
      const total = (logsRes.data as any[]).reduce((s, l) => s + Number(l.total_amount || 0), 0);
      setPendingWorkLogsTotal(total);
    }
    setLoading(false);
  }, [user]);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  useEffect(() => {
    supabase
      .from('financial_categories' as any)
      .select('slug, name, type, color, is_system, sort_order')
      .order('sort_order')
      .then(({ data }) => {
        if (data) {
          setCustomCategories((data as any[]).map((item) => ({
            value: item.slug,
            label: item.name,
            type: item.type,
            color: item.color,
            isSystem: item.is_system,
            sortOrder: item.sort_order,
          })));
        }
      });
  }, []);

  const mergedCategories = useMemo(() => mergeFinancialCategories(customCategories), [customCategories]);

  useEffect(() => {
    if (!user) return;

    const channel = supabase
      .channel(`finance-live-${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'financial_transactions' }, () => {
        void fetchAll();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bank_accounts' }, () => {
        void fetchAll();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'clients' }, () => {
        void fetchAll();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bank_transfers' }, () => {
        void fetchAll();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'budgets' }, () => {
        void fetchAll();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payment_history' }, () => {
        void fetchAll();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'collaborator_work_logs' }, () => {
        void fetchAll();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchAll, user]);

  // Scroll to top when section changes
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0 });
    const container = pageRef.current?.closest('main');
    if (container instanceof HTMLElement) {
      container.scrollTo({ top: 0 });
    }
  }, [activeSection]);

  // Mark overdue transactions (fire-and-forget, only once per load)
  const overdueCheckedRef = useRef(false);
  useEffect(() => {
    if (!canEdit || overdueCheckedRef.current || transactions.length === 0) return;
    overdueCheckedRef.current = true;
    const today = new Date().toISOString().slice(0, 10);
    const overdueIds = transactions
      .filter(t => t.status === 'pending' && t.due_date && t.due_date < today)
      .map(t => t.id);
    if (overdueIds.length > 0) {
      supabase.from('financial_transactions')
        .update({ status: 'overdue' } as any)
        .in('id', overdueIds)
        .then(() => fetchAll());
    }
  }, [transactions, canEdit]);

  async function handleSaveBank() {
    if (!user || !(editingBankId ? canEdit : canCreate)) return;
    if (!bankForm.name) { toast.error('Nome da conta é obrigatório'); return; }
    if (editingBankId) {
      const { error } = await supabase.from('bank_accounts').update({
        name: bankForm.name, bank_name: bankForm.bank_name || null,
        account_type: bankForm.account_type, agency: bankForm.agency || null,
        account_number: bankForm.account_number || null,
        initial_balance: bankForm.initial_balance,
        current_balance: bankForm.initial_balance,
        color: bankForm.color,
      } as any).eq('id', editingBankId);
      if (error) { toast.error('Erro ao atualizar conta'); return; }
      toast.success('Conta atualizada!');
    } else {
      const { error } = await supabase.from('bank_accounts').insert({
        user_id: user.id, name: bankForm.name, bank_name: bankForm.bank_name || null,
        account_type: bankForm.account_type, agency: bankForm.agency || null,
        account_number: bankForm.account_number || null, initial_balance: bankForm.initial_balance,
        current_balance: bankForm.initial_balance, color: bankForm.color,
        is_main: bankAccounts.length === 0,
      } as any);
      if (error) { toast.error('Erro ao salvar conta'); return; }
      toast.success('Conta cadastrada!');
    }
    setBankDialogOpen(false);
    setEditingBankId(null);
    setBankForm({ name: '', bank_name: '', account_type: 'corrente', agency: '', account_number: '', initial_balance: 0, current_balance: 0, color: '#3B82F6' });
    fetchAll();
  }

  function openEditBank(acc: BankAccount) {
    if (!canEdit) return;
    setEditingBankId(acc.id);
    setBankForm({
      name: acc.name,
      bank_name: acc.bank_name ?? '',
      account_type: acc.account_type,
      agency: acc.agency ?? '',
      account_number: acc.account_number ?? '',
      initial_balance: Number(acc.initial_balance) || 0,
      current_balance: Number(acc.current_balance) || 0,
      color: acc.color,
    });
    setBankDialogOpen(true);
  }

  async function deleteBankConfirm(id: string) {
    if (!canDelete) return;
    const acc = bankAccounts.find((a) => a.id === id);
    if (!acc) return;
    const linked = transactions.some((t) => t.bank_account_id === id);
    const msg = linked
      ? `A conta "${acc.name}" possui lançamentos vinculados. Excluir mesmo assim? Os lançamentos ficarão sem conta.`
      : `Excluir a conta "${acc.name}"?`;
    if (!window.confirm(msg)) return;
    await deleteBank(id);
  }

  async function handleTransfer() {
    if (!user || !canCreate) return;
    if (!transferForm.from_account_id || !transferForm.to_account_id || !transferForm.amount) { toast.error('Preencha todos os campos'); return; }
    if (transferForm.from_account_id === transferForm.to_account_id) { toast.error('Selecione contas diferentes'); return; }
    const fromAcc = bankAccounts.find(a => a.id === transferForm.from_account_id);
    const toAcc = bankAccounts.find(a => a.id === transferForm.to_account_id);
    if (!fromAcc || !toAcc) return;
    const { error } = await supabase.from('bank_transfers').insert({
      user_id: user.id, from_account_id: transferForm.from_account_id,
      to_account_id: transferForm.to_account_id, amount: transferForm.amount,
      description: transferForm.description || `Transferência ${fromAcc.name} → ${toAcc.name}`,
      date: transferForm.date,
    } as any);
    if (error) { toast.error('Erro na transferência'); return; }
    toast.success('Transferência realizada!');
    setTransferDialogOpen(false);
    setTransferForm({ from_account_id: '', to_account_id: '', amount: 0, description: '', date: new Date().toISOString().slice(0, 10) });
    fetchAll();
  }

  async function markPaid(id: string) {
    if (!canEdit) return;
    // Mantido para compat. Mas o fluxo padrão agora abre o dialog de pagamento (parcial/total).
    const tx = transactions.find(t => t.id === id);
    if (tx) { setPaymentTx(tx); return; }
    await supabase.from('financial_transactions').update({ status: 'paid', paid_date: new Date().toISOString().slice(0, 10) } as any).eq('id', id);
    toast.success('Marcado como pago');
    fetchAll();
  }

  function openPayment(tx: Transaction) {
    if (!canEdit) return;
    setPaymentMode('full');
    setPaymentTx(tx);
  }

  async function deleteTransaction(id: string) {
    if (!canDelete) return;
    const { error } = await supabase.from('financial_transactions').delete().eq('id', id);
    if (error) { toast.error('Não foi possível excluir: pagamentos vinculados devem ser preservados.'); return; }
    toast.success('Lançamento removido');
    fetchAll();
  }

  async function deleteBank(id: string) {
    if (!canDelete) return;
    const { error } = await supabase.from('bank_accounts').delete().eq('id', id);
    if (error) { toast.error('Não foi possível excluir a conta vinculada ao histórico.'); return; }
    fetchAll(); toast.success('Conta removida');
  }

  function openEditTransaction(tx: Transaction) {
    if (!canEdit) { setDetailTx(tx); return; }
    setEditingTransaction(tx);
    setDialogOpen(true);
  }

  const monthOptions = useMemo(() => getMonthOptions(), []);
  const yearOptions = useMemo(() => getYearOptions(new Date().getFullYear()), []);
  const period = useMemo(() => {
    if (periodMode === 'custom') {
      const start = customStart || `${selectedYear}-${selectedMonth}-01`;
      const end = customEnd || today;
      return {
        start: start <= end ? start : end,
        end: end >= start ? end : start,
      };
    }
    if (periodMode === 'year') return { start: `${selectedYear}-01-01`, end: `${selectedYear}-12-31` };
    return getMonthRange(selectedYear, selectedMonth);
  }, [customEnd, customStart, periodMode, selectedMonth, selectedYear, today]);

  const periodTransactions = useMemo(
    () => transactions.filter((transaction) => isDateWithinRange(transaction.date, period.start, period.end)),
    [period.end, period.start, transactions]
  );

  // Computed — regras canônicas (finance-calc): só transações pagas contam como entrada/saída efetiva
  const summary = useMemo(() => summarizeFinance(periodTransactions, today), [periodTransactions, today]);
  // GLOBAL pending — sempre mostra TODOS os pendentes/vencidos, independente do filtro de período
  const globalPending = useMemo(() => {
    const all = transactions.filter(t => t.status === 'pending' || t.status === 'overdue' || t.status === 'parcial');
    const receivable = all.filter(t => t.type === 'income').reduce((s, t) => s + getOpenValue(t).toNumber(), 0);
    const payable = all.filter(t => t.type === 'expense').reduce((s, t) => s + getOpenValue(t).toNumber(), 0);
    const overdue = all.filter(t => t.status === 'overdue' || ((t.status === 'pending' || t.status === 'parcial') && t.due_date && t.due_date < today));
    const overdueAmount = overdue.reduce((s, t) => s + getOpenValue(t).toNumber(), 0);
    return { receivable, payable, overdueCount: overdue.length, overdueAmount, all };
  }, [transactions, today]);
  // Saldo trazido de períodos anteriores: saldo inicial das contas + movimentos pagos antes do período.
  // Garante: previousBalance + (Entradas − Saídas do período) = totalBankBalance.
  const previousBalance = useMemo(() => {
    const initial = bankAccounts.reduce((s, a) => s + Number(a.initial_balance || 0), 0);
    const before = transactions.filter(t => (t.status === 'paid' || t.status === 'parcial') && t.date && t.date < period.start);
    const inc = before.filter(t => t.type === 'income').reduce((s, t) => s + getPaidValue(t).toNumber(), 0);
    const exp = before.filter(t => t.type === 'expense').reduce((s, t) => s + getPaidValue(t).toNumber(), 0);
    return initial + inc - exp;
  }, [transactions, bankAccounts, period.start]);
  const totalIncome = summary.income;       // Entradas recebidas no período
  const totalExpense = summary.expense;     // Saídas pagas no período
  const profit = summary.profit;            // Resultado
  const accountBalances = useMemo(
    () => calculateAccountBalances(transactions, bankAccounts, bankTransfers),
    [transactions, bankAccounts, bankTransfers],
  );
  const bankAccountsWithBalance = useMemo(
    () => bankAccounts.map((account) => ({
      ...account,
      current_balance: accountBalances[account.id] ?? Number(account.initial_balance || 0),
    })),
    [accountBalances, bankAccounts],
  );
  const totalBankBalance = useMemo(
    () => calculateAvailableBalance(transactions, bankAccounts),
    [transactions, bankAccounts],
  );
  const closingBalance = previousBalance + profit;

  // Resumo mês a mês do ano selecionado (mesma regra do DRE: todos não cancelados no mês)
  const monthlyBalances = useMemo(() => {
    const valid = transactions.filter(t => t.status !== 'cancelled' && t.date);
    return getMonthOptions().map(({ value, label }) => {
      const { start, end } = getMonthRange(selectedYear, value);
      const inMonth = valid.filter(t => isDateWithinRange(t.date, start, end));
      const inc = inMonth.filter(t => t.type === 'income').reduce((s, t) => s + Number(t.amount), 0);
      const exp = inMonth.filter(t => t.type === 'expense').reduce((s, t) => s + Number(t.amount), 0);
      return { month: value, label, inc, exp, saldo: inc - exp };
    });
  }, [transactions, selectedYear]);

  // Movimentos por conta dentro do período (transações pagas + transferências)
  const accountPeriodMoves = useMemo(() => {
    const out: Record<string, { opening: number; inc: number; exp: number; closing: number }> = {};
    for (const acc of bankAccounts) {
      let opening = Number(acc.initial_balance || 0), inc = 0, exp = 0;
      for (const t of transactions) {
        if ((t.status !== 'paid' && t.status !== 'parcial') || (t as any).bank_account_id !== acc.id || !t.date) continue;
        const v = (t.type === 'income' ? 1 : -1) * getPaidValue(t).toNumber();
        if (t.date < period.start) opening += v;
        else if (t.date <= period.end) { if (v >= 0) inc += v; else exp -= v; }
      }
      for (const tr of bankTransfers as any[]) {
        const d: string = tr.date || '';
        const sign = tr.to_account_id === acc.id ? 1 : tr.from_account_id === acc.id ? -1 : 0;
        if (!sign) continue;
        const v = sign * Number(tr.amount || 0);
        if (d && d < period.start) opening += v;
        else if (!d || d <= period.end) { if (v >= 0) inc += v; else exp -= v; }
      }
      out[acc.id] = { opening, inc, exp, closing: opening + inc - exp };
    }
    return out;
  }, [bankAccounts, transactions, bankTransfers, period.start, period.end]);
  const pendingReceivable = globalPending.receivable;
  const pendingPayable = globalPending.payable;
  const overdueItems = globalPending.all.filter(t => (t.status === 'overdue') || ((t.status === 'pending' || t.status === 'parcial') && t.due_date && t.due_date < today));
  const paidIncome = summary.income;

  // Projected metrics + insights (executivo)
  const metrics = useMemo(
    () => computeFinancialMetrics({ transactions, bankAccounts: bankAccountsWithBalance, pendingWorkLogsTotal, today }),
    [transactions, bankAccountsWithBalance, pendingWorkLogsTotal, today]
  );
  const insights = useFinancialInsights({ transactions: transactions as any, bankAccounts: bankAccountsWithBalance, pendingWorkLogsTotal, today });

  const filtered = useMemo(() => {
    return periodTransactions.filter(t => {
      if (filterType !== 'all' && t.type !== filterType) return false;
      if (filterClient !== 'all' && t.client_id !== filterClient) return false;
      if (search && !t.description.toLowerCase().includes(search.toLowerCase())) return false;
      return true;
    });
  }, [periodTransactions, filterType, filterClient, search]);

  const chartData = useMemo(() => {
    const months: Record<string, { month: string; entrada: number; saida: number }> = {};
    periodTransactions.forEach(t => {
      const paidVal = getPaidValue(t).toNumber();
      if (paidVal <= 0) return;
      const m = t.date.slice(0, 7);
      if (!months[m]) months[m] = { month: m, entrada: 0, saida: 0 };
      if (t.type === 'income') months[m].entrada += paidVal;
      else months[m].saida += paidVal;
    });
    return Object.values(months).sort((a, b) => a.month.localeCompare(b.month)).slice(-6).map(m => ({
      ...m, month: financeMonthDate(m.month).toLocaleDateString('pt-BR', { month: 'short' }),
    }));
  }, [periodTransactions]);

  const clientProfitData = useMemo(() => {
    const map: Record<string, { name: string; income: number; material: number; labor: number; fuel: number; food: number; transport: number; other: number; linkedBudget: boolean }> = {};

    function resolveClientId(t: Transaction): string | null {
      if (t.client_id) return t.client_id;
      if (t.budget_id) {
        const b = budgetsList.find(b => b.id === t.budget_id);
        return b?.client_id || null;
      }
      return null;
    }

    periodTransactions.forEach(t => {
      const cid = resolveClientId(t);
      if (!cid) return;
      const client = clients.find(c => c.id === cid);
      if (!client) return;
      if (!map[cid]) map[cid] = { name: client.name, income: 0, material: 0, labor: 0, fuel: 0, food: 0, transport: 0, other: 0, linkedBudget: false };
      if (t.budget_id) map[cid].linkedBudget = true;
      if (t.type === 'income') map[cid].income += Number(t.amount);
      else {
        if (t.category === 'material') map[cid].material += Number(t.amount);
        else if (t.category === 'labor' || t.category === 'commission') map[cid].labor += Number(t.amount);
        else if (t.category === 'fuel') map[cid].fuel += Number(t.amount);
        else if (t.category === 'food') map[cid].food += Number(t.amount);
        else if (t.category === 'transport') map[cid].transport += Number(t.amount);
        else map[cid].other += Number(t.amount);
      }
    });
    return Object.values(map).map(c => {
      const totalExpense = c.material + c.labor + c.fuel + c.food + c.transport + c.other;
      const profit = c.income - totalExpense;
      return {
        ...c,
        totalExpense,
        profit,
        margin: c.income > 0 ? (profit / c.income * 100) : 0,
        noCostsLinked: c.income > 0 && totalExpense === 0,
      };
    }).sort((a, b) => b.profit - a.profit);
  }, [periodTransactions, clients, budgetsList]);

  const dreData = useMemo(() => {
    const monthTx = periodTransactions.filter(t => t.status !== 'cancelled');
    const revenue = monthTx.filter(t => t.type === 'income').reduce((s, t) => s + Number(t.amount), 0);
    const expenses = monthTx.filter(t => t.type === 'expense');
    const fixedExp = expenses.filter(t => isFixedExpense(t.category, t.is_fixed)).reduce((s, t) => s + Number(t.amount), 0);
    const varExp = expenses.filter(t => !isFixedExpense(t.category, t.is_fixed)).reduce((s, t) => s + Number(t.amount), 0);
    const byCategory: Record<string, number> = {};
    expenses.forEach(t => {
      byCategory[t.category] = (byCategory[t.category] || 0) + Number(t.amount);
    });
    return { revenue, fixedExp, varExp, totalExp: fixedExp + varExp, profit: revenue - fixedExp - varExp, byCategory };
  }, [periodTransactions]);

  const reportCatLabel = useCallback((c: string) => getCategoryLabel(mergedCategories, c) || 'Outros', [mergedCategories]);
  const reportClientName = useCallback((id: string) => clients.find((c) => c.id === id)?.name || 'Cliente', [clients]);
  const expenseByCat = useMemo(() => {
    const counts: Record<string, number> = {};
    periodTransactions.filter(t => t.type === 'expense').forEach(t => {
      const cat = getCategoryLabel(mergedCategories, t.category);
      counts[cat] = (counts[cat] || 0) + Number(t.amount);
    });
    return Object.entries(counts).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
  }, [mergedCategories, periodTransactions]);

  const periodLabel = useMemo(() => {
    if (periodMode === 'custom') {
      return `${new Date(`${period.start}T12:00:00`).toLocaleDateString('pt-BR')} → ${new Date(`${period.end}T12:00:00`).toLocaleDateString('pt-BR')}`;
    }
    if (periodMode === 'year') return `ano de ${selectedYear}`;


    return new Date(`${selectedYear}-${selectedMonth}-01T12:00:00`).toLocaleDateString('pt-BR', {
      month: 'long',
      year: 'numeric',
    });
  }, [period.end, period.start, periodMode, selectedMonth, selectedYear]);

  // Mini cards config
  const miniCards = [
    { id: 'lancamentos' as Section, title: 'Lançamentos', icon: Receipt, value: String(periodTransactions.length), sub: 'registros', color: 'text-primary' },
    { id: 'dre' as Section, title: 'DRE', icon: BarChart3, value: formatBRL(dreData.profit), sub: 'resultado do período', color: dreData.profit >= 0 ? 'text-success' : 'text-destructive' },
    { id: 'despesas' as Section, title: 'Despesas', icon: PieChartIcon, value: formatBRL(dreData.totalExp), sub: `${formatBRL(dreData.fixedExp)} fixas`, color: 'text-destructive' },
    { id: 'vencer' as Section, title: 'A Vencer', icon: Clock, value: String(globalPending.all.length), sub: formatBRL(pendingPayable + pendingReceivable), color: 'text-warning' },
    { id: 'recebidos' as Section, title: 'Recebidos', icon: CheckCircle2, value: formatBRL(paidIncome), sub: 'total recebido', color: 'text-success' },
    { id: 'relatorio' as Section, title: 'Relatório', icon: FileBarChart, value: String(clientProfitData.length), sub: 'clientes', color: 'text-info' },
    { id: 'contas' as Section, title: 'Contas', icon: Building2, value: formatBRL(totalBankBalance), sub: `${bankAccounts.length} conta(s)`, color: 'text-primary' },
    { id: 'marcos' as Section, title: 'Marcos', icon: Milestone, value: '—', sub: 'recebimentos', color: 'text-accent' },
    { id: 'colaboradores' as Section, title: 'Colaboradores', icon: Users, value: formatBRL(pendingWorkLogsTotal), sub: 'horas a pagar', color: 'text-info' },
  ];
  function renderSection() {
    switch (activeSection) {
      case 'lancamentos': return renderLancamentos();
      case 'dre': return renderDRE();
      case 'despesas': return renderDespesas();
      case 'vencer': return (
        <Tabs value={accountsView} onValueChange={(value) => setSearchParams(previous => {
          const next = new URLSearchParams(previous);
          next.set('contasView', value);
          return next;
        })} className="space-y-4">
          <TabsList className="grid h-auto w-full grid-cols-2 sm:w-auto sm:inline-flex" aria-label="Contas e recebimentos">
            <TabsTrigger value="aberto" className="whitespace-normal">Contas em aberto</TabsTrigger>
            <TabsTrigger value="historico" className="whitespace-normal">Histórico e recibos</TabsTrigger>
          </TabsList>
          <TabsContent value="aberto">{renderAVencer()}</TabsContent>
          <TabsContent value="historico" className="space-y-4">
            <p className="text-sm text-muted-foreground">Consulte os pagamentos por orçamento e gere os recibos para seus clientes. Este histórico reúne todos os períodos.</p>
            <BudgetReceiptsHistory />
          </TabsContent>
        </Tabs>
      );
      case 'recebidos': return renderRecebidos();
      case 'relatorio': return renderRelatorio();
      case 'contas': return renderContas();
      case 'marcos': return <MilestoneReceivables />;
      case 'fluxo': return <CashFlowForecast transactions={transactions as any} startingBalance={totalBankBalance} />;
      case 'obras': return <ProjectProfitability />;
      case 'colaboradores':
        return (
          <CollaboratorTab
            userId={user?.id ?? ''}
            budgets={budgetsList}
            clients={clients}
            bankAccounts={bankAccountsWithBalance as any}
            onChange={fetchAll}
          />
        );
      default: return renderHome();
    }
  }

  function renderHome() {
    const recentTransactions = [...periodTransactions]
      .sort((a, b) => (b.paid_date || b.date).localeCompare(a.paid_date || a.date))
      .slice(0, 8);

    const quickActions: { id: Section | 'new'; label: string; icon: typeof Plus; onClick: () => void }[] = [
      { id: 'new', label: 'Lançar', icon: Plus, onClick: () => setDialogOpen(true) },
      { id: 'contas', label: 'Contas', icon: Building2, onClick: () => setActiveSection('contas') },
      { id: 'vencer', label: 'A Vencer', icon: Clock, onClick: () => setActiveSection('vencer') },
      { id: 'recebidos', label: 'Recebidos', icon: CheckCircle2, onClick: () => setActiveSection('recebidos') },
      { id: 'dre', label: 'DRE', icon: BarChart3, onClick: () => setActiveSection('dre') },
      { id: 'despesas', label: 'Despesas', icon: PieChartIcon, onClick: () => setActiveSection('despesas') },
      { id: 'relatorio', label: 'Relatório', icon: FileBarChart, onClick: () => setActiveSection('relatorio') },
      { id: 'marcos', label: 'Marcos', icon: Milestone, onClick: () => setActiveSection('marcos') },
      { id: 'colaboradores', label: 'Colaboradores', icon: Users, onClick: () => setActiveSection('colaboradores') },
      { id: 'lancamentos', label: 'Histórico', icon: Receipt, onClick: () => setActiveSection('lancamentos') },
    ];

    return (
      <>
        {/* HERO PREMIUM — Saldo do período (igual ao DRE) */}
        <motion.div variants={itemVariants}>
          <Card className="overflow-hidden border-border/60 shadow-soft relative bg-card">
            <div className="pointer-events-none absolute -top-24 -right-16 h-56 w-56 rounded-full bg-primary/10 blur-3xl" />
            <CardContent className="p-6 sm:p-8 space-y-6 relative">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1.5">
                  <p className="text-[11px] uppercase tracking-[0.22em] text-muted-foreground font-bold">Saldo do período (DRE)</p>
                  <p className={`text-4xl sm:text-5xl font-bold font-display tracking-tight tabular-nums ${dreData.profit >= 0 ? 'text-foreground' : 'text-destructive'}`}>
                    {formatBRL(dreData.profit)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {periodLabel} · entradas − saídas do período
                  </p>
                </div>
                <button
                  onClick={() => setActiveSection('dre')}
                  className="rounded-full bg-muted hover:bg-accent transition-colors p-2.5 text-foreground"
                  title="Ver DRE completo"
                >
                  <BarChart3 className="h-4 w-4" />
                </button>
              </div>

              {/* 3 KPIs — Entradas / Saídas / Resultado */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 sm:gap-8 pt-5 border-t border-border/60">
                <div>
                  <div className="flex items-center gap-1.5 text-success text-[10px] uppercase tracking-[0.18em] font-bold">
                    <ArrowUpRight className="h-3.5 w-3.5" /> Entradas
                  </div>
                  <p className="text-lg sm:text-2xl font-bold font-display mt-1.5 text-success tabular-nums">{formatBRL(dreData.revenue)}</p>
                </div>
                <div>
                  <div className="flex items-center gap-1.5 text-destructive text-[10px] uppercase tracking-[0.18em] font-bold">
                    <ArrowDownRight className="h-3.5 w-3.5" /> Saídas
                  </div>
                  <p className="text-lg sm:text-2xl font-bold font-display mt-1.5 text-destructive tabular-nums">{formatBRL(dreData.totalExp)}</p>
                </div>
                <div>
                  <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.18em] font-bold" style={{ color: dreData.profit >= 0 ? 'hsl(var(--success))' : 'hsl(var(--destructive))' }}>
                    <DollarSign className="h-3.5 w-3.5" /> Resultado
                  </div>
                  <p className={`text-lg sm:text-2xl font-bold font-display mt-1.5 tabular-nums ${dreData.profit >= 0 ? 'text-success' : 'text-destructive'}`}>{formatBRL(dreData.profit)}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </motion.div>

        {/* Saldo mês a mês do ano selecionado */}
        <motion.div variants={itemVariants}>
          <Card className="card-premium">
            <CardHeader className="pb-2">
              <CardTitle className="text-xs uppercase tracking-[0.18em] text-muted-foreground font-bold">Saldo mês a mês — {selectedYear}</CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-xs tabular-nums">
                <thead><tr className="text-muted-foreground text-left">
                  <th className="py-1.5 pr-2">Mês</th><th className="text-right px-2">Entradas</th><th className="text-right px-2">Saídas</th><th className="text-right pl-2">Saldo (DRE)</th>
                </tr></thead>
                <tbody>
                  {monthlyBalances.map(m => (
                    <tr key={m.month}
                      onClick={() => { setPeriodMode('month'); setSelectedMonth(m.month); }}
                      className={`border-t border-border/50 cursor-pointer hover:bg-accent/40 ${periodMode === 'month' && selectedMonth === m.month ? 'bg-primary/10 font-semibold' : ''}`}>
                      <td className="py-1.5 pr-2 capitalize">{m.label}</td>
                      <td className="text-right px-2 text-success">{formatBRL(m.inc)}</td>
                      <td className="text-right px-2 text-destructive">{formatBRL(m.exp)}</td>
                      <td className={`text-right pl-2 font-semibold ${m.saldo >= 0 ? 'text-success' : 'text-destructive'}`}>{formatBRL(m.saldo)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-[10px] text-muted-foreground mt-2">Toque em um mês para filtrar todo o Financeiro por ele.</p>
            </CardContent>
          </Card>
        </motion.div>
        <motion.div variants={itemVariants}>
          <div className="flex gap-3 overflow-x-auto pb-2 -mx-1 px-1 scrollbar-hide">
            {quickActions.filter(action => action.id !== 'new' || canCreate).map((action) => (
              <button
                key={action.id}
                onClick={action.onClick}
                className="flex flex-col items-center gap-2 min-w-[72px] group"
              >
                <div className={`h-14 w-14 rounded-2xl flex items-center justify-center transition-all group-hover:scale-105 group-active:scale-95 ${
                  action.id === 'new'
                    ? 'gradient-primary text-primary-foreground shadow-primary'
                    : 'bg-card border border-border text-foreground group-hover:border-primary/30 group-hover:bg-accent'
                }`}>
                  <action.icon className="h-5 w-5" />
                </div>
                <span className="text-[11px] font-medium text-muted-foreground text-center leading-tight">{action.label}</span>
              </button>
            ))}
          </div>
        </motion.div>

        {/* Indicadores essenciais para Marcenaria (sem jargão de startup, 100% clicáveis) */}
        <motion.div variants={itemVariants}>
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 sm:gap-3">
            <Card className={`border-l-4 cursor-pointer hover:bg-accent/20 transition-colors ${metrics.projectedBalance >= 0 ? 'border-l-success' : 'border-l-destructive'}`} onClick={() => setActiveSection('fluxo')}>
              <CardContent className="p-3">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold flex items-center gap-1">
                  <Sparkles className="h-3 w-3" /> Saldo Projetado (30d)
                </p>
                <p className={`text-base sm:text-lg font-bold font-display tabular-nums mt-0.5 ${metrics.projectedBalance >= 0 ? 'text-success' : 'text-destructive'}`}>
                  {formatBRL(metrics.projectedBalance)}
                </p>
                <p className="text-[10px] text-muted-foreground">caixa + a receber − a pagar (30d)</p>
              </CardContent>
            </Card>
            <Card className="border-l-4 border-l-success cursor-pointer hover:bg-accent/20 transition-colors" onClick={() => setActiveSection('vencer')}>
              <CardContent className="p-3">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold flex items-center gap-1">
                  <ArrowUpRight className="h-3 w-3" /> A Receber (Em Aberto)
                </p>
                <p className="text-base sm:text-lg font-bold font-display text-success tabular-nums mt-0.5">{formatBRL(pendingReceivable)}</p>
                <p className="text-[10px] text-muted-foreground">próximos 30d: {formatBRL(metrics.projectedReceivables)}</p>
              </CardContent>
            </Card>
            <Card className="border-l-4 border-l-destructive cursor-pointer hover:bg-accent/20 transition-colors" onClick={() => setActiveSection('vencer')}>
              <CardContent className="p-3">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold flex items-center gap-1">
                  <ArrowDownRight className="h-3 w-3" /> A Pagar (Em Aberto)
                </p>
                <p className="text-base sm:text-lg font-bold font-display text-destructive tabular-nums mt-0.5">{formatBRL(pendingPayable + pendingWorkLogsTotal)}</p>
                <p className="text-[10px] text-muted-foreground">próximos 30d: {formatBRL(metrics.projectedPayables)}</p>
              </CardContent>
            </Card>
            <Card className={`border-l-4 cursor-pointer hover:bg-accent/20 transition-colors ${(dreData.revenue > 0 ? (dreData.profit / dreData.revenue) * 100 : 0) >= 20 ? 'border-l-success' : (dreData.revenue > 0 ? (dreData.profit / dreData.revenue) * 100 : 0) > 0 ? 'border-l-warning' : 'border-l-destructive'}`} onClick={() => setActiveSection('dre')}>
              <CardContent className="p-3">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold flex items-center gap-1">
                  <TrendingUp className="h-3 w-3" /> Margem Líquida
                </p>
                <p className={`text-base sm:text-lg font-bold font-display tabular-nums mt-0.5 ${(dreData.revenue > 0 ? (dreData.profit / dreData.revenue) * 100 : 0) >= 20 ? 'text-success' : (dreData.revenue > 0 ? (dreData.profit / dreData.revenue) * 100 : 0) > 0 ? 'text-warning' : 'text-destructive'}`}>
                  {(dreData.revenue > 0 ? (dreData.profit / dreData.revenue) * 100 : 0).toFixed(1)}%
                </p>
                <p className="text-[10px] text-muted-foreground">sobre entradas do período</p>
              </CardContent>
            </Card>
            <Card className={`border-l-4 cursor-pointer hover:bg-accent/20 transition-colors ${globalPending.overdueCount > 0 ? 'border-l-destructive' : 'border-l-success'}`} onClick={() => setActiveSection('vencer')}>
              <CardContent className="p-3">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold flex items-center gap-1">
                  <AlertTriangle className="h-3 w-3" /> Em Atraso
                </p>
                <p className={`text-base sm:text-lg font-bold font-display tabular-nums mt-0.5 ${globalPending.overdueCount > 0 ? 'text-destructive' : 'text-success'}`}>
                  {formatBRL(globalPending.overdueAmount)}
                </p>
                <p className="text-[10px] text-muted-foreground">{globalPending.overdueCount} conta(s) vencida(s)</p>
              </CardContent>
            </Card>
            <Card className="border-l-4 border-l-info cursor-pointer hover:bg-accent/20 transition-colors" onClick={() => setActiveSection('colaboradores')}>
              <CardContent className="p-3">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold flex items-center gap-1">
                  <Users className="h-3 w-3" /> Equipe Pendente
                </p>
                <p className="text-base sm:text-lg font-bold font-display text-info tabular-nums mt-0.5">{formatBRL(pendingWorkLogsTotal)}</p>
                <p className="text-[10px] text-muted-foreground">horas ainda não lançadas</p>
              </CardContent>
            </Card>
          </div>
        </motion.div>

        {/* Advisor — Sugestões e críticas */}
        <motion.div variants={itemVariants}>
          <FinancialAdvisor
            insights={insights}
            onAction={(ins) => {
              if (ins.id === 'work-pending') setActiveSection('colaboradores');
              else if (ins.id.startsWith('overdue') || ins.id === 'projected-negative') setActiveSection('vencer');
              else if (ins.id === 'receivables-old') setActiveSection('vencer');
            }}
          />
        </motion.div>

        {/* ============ POWER BI ROW: Evolução Mensal (Bar) + Análise por Categoria (Donut) ============ */}
        <div className="grid gap-4 lg:grid-cols-2">
          <motion.div variants={itemVariants}>
            <Card className="card-premium h-full">
              <CardHeader className="pb-2">
                <CardTitle className="text-xs uppercase tracking-[0.18em] text-muted-foreground font-bold">Evolução Mensal</CardTitle>
              </CardHeader>
              <CardContent>
                {chartData.length > 0 ? (
                  <ResponsiveContainer width="100%" height={260}>
                    <BarChart data={chartData} margin={{ top: 10, right: 10, left: -15, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                      <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }} />
                      <YAxis axisLine={false} tickLine={false} tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }} tickFormatter={(v) => `R$${(v / 1000).toFixed(0)}k`} />
                      <Tooltip
                        formatter={(value: number) => formatBRL(value)}
                        contentStyle={{ borderRadius: '0.75rem', border: '1px solid hsl(var(--border))', background: 'hsl(var(--popover))', fontSize: '12px', color: 'hsl(var(--foreground))' }}
                        cursor={{ fill: 'hsl(var(--accent) / 0.3)' }}
                      />
                      <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }} iconType="circle" />
                      <Bar dataKey="entrada" name="Entradas" fill="hsl(var(--success))" radius={[6, 6, 0, 0]} maxBarSize={36} />
                      <Bar dataKey="saida" name="Saídas" fill="hsl(var(--destructive))" radius={[6, 6, 0, 0]} maxBarSize={36} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-[260px] flex items-center justify-center text-sm text-muted-foreground">Sem dados no período</div>
                )}
              </CardContent>
            </Card>
          </motion.div>

          <motion.div variants={itemVariants}>
            <Card className="card-premium h-full">
              <CardHeader className="pb-2">
                <CardTitle className="text-xs uppercase tracking-[0.18em] text-muted-foreground font-bold">Análise por Categoria</CardTitle>
              </CardHeader>
              <CardContent>
                {expenseByCat.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-4 items-center">
                    <ResponsiveContainer width="100%" height={200}>
                      <PieChart>
                        <Pie data={expenseByCat} cx="50%" cy="50%" innerRadius={50} outerRadius={80} paddingAngle={3} dataKey="value">
                          {expenseByCat.map((_, i) => <Cell key={i} fill={EXPENSE_COLORS[i % EXPENSE_COLORS.length]} stroke="hsl(var(--card))" strokeWidth={2} />)}
                        </Pie>
                        <Tooltip
                          formatter={(value: number) => formatBRL(value)}
                          contentStyle={{ borderRadius: '0.75rem', border: '1px solid hsl(var(--border))', background: 'hsl(var(--popover))', fontSize: '12px', color: 'hsl(var(--foreground))' }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                    <ul className="space-y-1.5 text-xs">
                      {expenseByCat.slice(0, 6).map((d, i) => (
                        <li key={d.name} className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: EXPENSE_COLORS[i % EXPENSE_COLORS.length] }} />
                            <span className="truncate text-foreground/80">{d.name}</span>
                          </div>
                          <span className="font-semibold tabular-nums shrink-0">{formatBRL(d.value)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <div className="h-[200px] flex items-center justify-center text-sm text-muted-foreground">Sem despesas no período</div>
                )}
              </CardContent>
            </Card>
          </motion.div>
        </div>

        {/* Contas — cards horizontais */}
        {bankAccounts.length > 0 && (
          <motion.div variants={itemVariants} className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <h3 className="text-xs font-bold uppercase tracking-[0.18em] text-muted-foreground">Minhas contas</h3>
              <button onClick={() => setActiveSection('contas')} className="text-xs font-medium text-primary hover:underline">
                Ver todas
              </button>
            </div>
            <div className="flex gap-3 overflow-x-auto pb-2 -mx-1 px-1 scrollbar-hide snap-x">
              {bankAccountsWithBalance.slice(0, 6).map(acc => (
                <Card
                  key={acc.id}
                  onClick={() => setActiveSection('contas')}
                  className="min-w-[220px] sm:min-w-[240px] snap-start cursor-pointer overflow-hidden border-0 shadow-md hover:shadow-lg transition-all relative"
                  style={{ background: `linear-gradient(135deg, ${acc.color} 0%, ${acc.color}cc 100%)` }}
                >
                  <CardContent className="p-4 text-white relative z-10 space-y-3">
                    <div className="flex items-start justify-between">
                      <div className="rounded-lg bg-white/15 p-2">
                        <Building2 className="h-4 w-4" />
                      </div>
                      {acc.is_main && (
                        <span className="text-[9px] uppercase tracking-wider bg-white/20 rounded-full px-2 py-0.5 font-semibold">Principal</span>
                      )}
                    </div>
                    <div>
                      <p className="text-xs text-white/80 font-medium truncate">{acc.name}</p>
                      <p className="text-[10px] text-white/60 truncate">{acc.bank_name || acc.account_type}</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-white/60 uppercase tracking-wider">Saldo</p>
                      <p className="text-lg font-bold font-display">{formatBRL(acc.current_balance)}</p>
                    </div>
                  </CardContent>
                </Card>
              ))}
              <button
                disabled={!canCreate}
                onClick={() => { setActiveSection('contas'); setBankDialogOpen(true); }}
                className="min-w-[120px] snap-start rounded-lg border-2 border-dashed border-border hover:border-primary/40 hover:bg-accent/50 transition-colors flex flex-col items-center justify-center gap-2 text-muted-foreground hover:text-primary"
              >
                <Plus className="h-5 w-5" />
                <span className="text-xs font-medium">Nova conta</span>
              </button>
            </div>
          </motion.div>
        )}

        {/* Atividade recente */}
        <motion.div variants={itemVariants}>
          <Card className="card-premium">
            <CardHeader className="flex flex-row items-center justify-between pb-3">
              <div>
                <CardTitle className="text-xs uppercase tracking-[0.18em] text-muted-foreground font-bold">Extrato — atividade recente</CardTitle>
                <p className="text-[11px] text-muted-foreground mt-0.5">{recentTransactions.length} {recentTransactions.length === 1 ? 'lançamento' : 'lançamentos'}</p>
              </div>
              <button onClick={() => setActiveSection('lancamentos')} className="text-xs font-medium text-primary hover:underline">
                Ver tudo
              </button>
            </CardHeader>
            <CardContent className="p-0">
              {recentTransactions.length === 0 ? (
                <div className="text-center py-12 px-4">
                  <Receipt className="h-10 w-10 text-muted-foreground/40 mx-auto mb-3" />
                  <p className="text-sm text-muted-foreground">Nenhum lançamento neste período.</p>
                  <Button disabled={!canCreate} size="sm" variant="outline" className="mt-4" onClick={() => setDialogOpen(true)}>
                    <Plus className="h-3.5 w-3.5 mr-1.5" /> Criar primeiro lançamento
                  </Button>
                </div>
              ) : (
                <ul className="divide-y divide-border">
                  {recentTransactions.map((tx) => {
                    const clientName = tx.client_id ? clients.find(c => c.id === tx.client_id)?.name : null;
                    const isIncome = tx.type === 'income';
                    return (
                      <li
                        key={tx.id}
                        className="group flex items-center gap-3 px-4 sm:px-5 py-3 hover:bg-accent/40 cursor-pointer transition-colors"
                        onClick={() => openEditTransaction(tx)}
                      >
                        <div className={`h-10 w-10 rounded-full flex items-center justify-center shrink-0 ${
                          isIncome ? 'bg-success/15 text-success' : 'bg-destructive/15 text-destructive'
                        }`}>
                          {isIncome ? <ArrowUpRight className="h-4 w-4" /> : <ArrowDownRight className="h-4 w-4" />}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium truncate">{tx.description}</p>
                          <p className="text-xs text-muted-foreground truncate">
                            {clientName ? `${clientName} • ` : ''}
                            {new Date(tx.date + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className={`text-sm font-bold tabular-nums ${isIncome ? 'text-success' : 'text-destructive'}`}>
                            {isIncome ? '+' : '−'} {formatBRL(Number(tx.amount))}
                          </p>
                          <span className={`inline-flex rounded-full px-1.5 py-0.5 text-[9px] font-semibold mt-0.5 ${statusConfig[tx.status]?.className ?? ''}`}>
                            {statusConfig[tx.status]?.label ?? tx.status}
                          </span>
                        </div>
                        <div className="hidden sm:flex items-center gap-0.5 ml-1 opacity-0 group-hover:opacity-100 transition-opacity">
                          <Button disabled={!canEdit} size="icon" variant="ghost" className="h-7 w-7 rounded-full" onClick={(e) => { e.stopPropagation(); openEditTransaction(tx); }} title="Editar">
                            <Pencil className="h-3.5 w-3.5 text-muted-foreground" />
                          </Button>
                          <Button disabled={!canEdit} size="icon" variant="ghost" className="h-7 w-7 rounded-full" onClick={(e) => { e.stopPropagation(); deleteTransaction(tx.id); }} title="Excluir">
                            <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
        </motion.div>

        {/* Resumo rápido — A Receber / A Pagar */}
        <div className="grid gap-3 sm:grid-cols-2">
          <motion.div variants={itemVariants}>
            <Card
              className="cursor-pointer hover:shadow-md transition-shadow border-l-4 border-l-success"
              onClick={() => setActiveSection('vencer')}
            >
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">A receber no período</p>
                  <p className="text-xl font-bold font-display text-success mt-1 tabular-nums">{formatBRL(pendingReceivable)}</p>
                </div>
                <ArrowUpRight className="h-5 w-5 text-success/60" />
              </CardContent>
            </Card>
          </motion.div>
          <motion.div variants={itemVariants}>
            <Card
              className="cursor-pointer hover:shadow-md transition-shadow border-l-4 border-l-destructive"
              onClick={() => setActiveSection('vencer')}
            >
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">A pagar no período</p>
                  <p className="text-xl font-bold font-display text-destructive mt-1 tabular-nums">{formatBRL(pendingPayable)}</p>
                </div>
                <ArrowDownRight className="h-5 w-5 text-destructive/60" />
              </CardContent>
            </Card>
          </motion.div>
        </div>
      </>
    );
  }

  function renderLancamentos() {
    return (
      <Card className="border-0 shadow-sm">
        <CardHeader className="flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between pb-4">
          <div>
            <CardTitle className="text-base font-display">Todos os Lançamentos</CardTitle>
            <p className="text-xs text-muted-foreground mt-1">{filtered.length} {filtered.length === 1 ? 'registro' : 'registros'}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input className="pl-9 w-44 h-9 rounded-full bg-muted/40 border-0 focus-visible:ring-1" placeholder="Buscar..." value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            <Select value={filterType} onValueChange={setFilterType}>
              <SelectTrigger className="w-32 h-9 rounded-full bg-muted/40 border-0"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos</SelectItem>
                <SelectItem value="income">Receitas</SelectItem>
                <SelectItem value="expense">Despesas</SelectItem>
              </SelectContent>
            </Select>
            <Select value={filterClient} onValueChange={setFilterClient}>
              <SelectTrigger className="w-40 h-9 rounded-full bg-muted/40 border-0"><SelectValue placeholder="Cliente" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos clientes</SelectItem>
                {clients.map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {filtered.length === 0 ? (
            <div className="text-center py-16 px-4">
              <Receipt className="h-10 w-10 text-muted-foreground/40 mx-auto mb-3" />
              <p className="text-sm text-muted-foreground">Nenhum lançamento encontrado.</p>
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {filtered.map((tx) => {
                const clientName = tx.client_id ? clients.find(c => c.id === tx.client_id)?.name : null;
                const isIncome = tx.type === 'income';
                return (
                  <li key={tx.id} className="group flex items-center gap-3 px-4 sm:px-6 py-3.5 hover:bg-accent/40 transition-colors">
                    <div className={`h-11 w-11 rounded-full flex items-center justify-center shrink-0 ${
                      isIncome ? 'bg-success/10 text-success' : 'bg-destructive/10 text-destructive'
                    }`}>
                      {isIncome ? <ArrowUpRight className="h-5 w-5" /> : <ArrowDownRight className="h-5 w-5" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-medium truncate">{tx.description}</p>
                        {tx.order_number && <span className="text-[9px] bg-accent text-accent-foreground rounded-full px-1.5 py-0.5 font-semibold shrink-0">OS {tx.order_number}</span>}
                      </div>
                      <p className="text-xs text-muted-foreground truncate">
                        {clientName ? `${clientName} • ` : ''}
                        {getCategoryLabel(mergedCategories, tx.category)} • {new Date(tx.date + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className={`text-sm font-bold ${isIncome ? 'text-success' : 'text-destructive'}`}>
                        {isIncome ? '+' : '−'} {formatBRL(Number(tx.amount))}
                      </p>
                      <span className={`inline-flex rounded-full px-2 py-0.5 text-[9px] font-semibold mt-0.5 ${statusConfig[tx.status]?.className ?? ''}`}>
                        {statusConfig[tx.status]?.label ?? tx.status}
                      </span>
                    </div>
                    <div className="flex items-center gap-0.5 ml-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      {(tx.status === 'pending' || tx.status === 'overdue') && (
                        <Button disabled={!canEdit} size="sm" variant="ghost" className="h-8 text-xs rounded-full" onClick={() => markPaid(tx.id)}>
                          {isIncome ? 'Receber' : 'Pagar'}
                        </Button>
                      )}
                      <Button disabled={!canEdit} size="icon" variant="ghost" className="h-8 w-8 rounded-full" onClick={() => openEditTransaction(tx)} title="Editar">
                        <Pencil className="h-3.5 w-3.5 text-muted-foreground" />
                      </Button>
                      <Button disabled={!canEdit} size="icon" variant="ghost" className="h-8 w-8 rounded-full" onClick={() => deleteTransaction(tx.id)} title="Excluir">
                        <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    );
  }

  function renderDRE() {
    return (
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base font-display">DRE — {periodLabel}</CardTitle></CardHeader>
          <CardContent>
            <div className="space-y-3">
              <div className="flex justify-between py-2 border-b border-border">
                <span className="text-sm font-semibold">Receita Bruta</span>
                <span className="text-sm font-bold text-success">{formatBRL(dreData.revenue)}</span>
              </div>
              <div className="flex justify-between py-2 pl-4">
                <span className="text-sm text-muted-foreground">(-) Despesas Fixas</span>
                <span className="text-sm text-destructive">{formatBRL(dreData.fixedExp)}</span>
              </div>
              <p className="text-[10px] text-muted-foreground pl-4 -mt-2">Aluguel, Salários, Água/Luz/Internet, Manutenção</p>
              <div className="flex justify-between py-2 pl-4">
                <span className="text-sm text-muted-foreground">(-) Despesas Variáveis</span>
                <span className="text-sm text-destructive">{formatBRL(dreData.varExp)}</span>
              </div>
              <p className="text-[10px] text-muted-foreground pl-4 -mt-2">Materiais, Impostos, Comissões, Fretes, Mão de obra extra</p>
              {Object.entries(dreData.byCategory).length > 0 && (
                <div className="pl-8 space-y-1 border-l-2 border-muted ml-4">
                  {Object.entries(dreData.byCategory).map(([cat, val]) => (
                    <div key={cat} className="flex justify-between py-1">
                      <span className="text-xs text-muted-foreground">{getCategoryLabel(mergedCategories, cat)}</span>
                      <span className="text-xs text-destructive">{formatBRL(val)}</span>
                    </div>
                  ))}
                </div>
              )}
              <div className="flex justify-between py-2 border-t border-border">
                <span className="text-sm font-medium">Total Despesas</span>
                <span className="text-sm font-semibold text-destructive">{formatBRL(dreData.totalExp)}</span>
              </div>
              <div className="flex justify-between py-3 bg-accent/50 rounded-lg px-4 -mx-2">
                <span className="text-sm font-bold">Resultado Líquido</span>
                <span className={`text-lg font-bold ${dreData.profit >= 0 ? 'text-success' : 'text-destructive'}`}>{formatBRL(dreData.profit)}</span>
              </div>
              {dreData.revenue > 0 && (
                <p className="text-xs text-muted-foreground text-center">Margem líquida: {((dreData.profit / dreData.revenue) * 100).toFixed(1)}%</p>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base font-display">Despesas por Categoria</CardTitle></CardHeader>
          <CardContent className="flex flex-col items-center">
            {expenseByCat.length > 0 ? (
              <>
                <ResponsiveContainer width={200} height={200}>
                  <PieChart>
                    <Pie data={expenseByCat} cx="50%" cy="50%" innerRadius={55} outerRadius={85} paddingAngle={3} dataKey="value">
                      {expenseByCat.map((_, i) => <Cell key={i} fill={EXPENSE_COLORS[i % EXPENSE_COLORS.length]} />)}
                    </Pie>
                    <Tooltip formatter={(value: number) => formatBRL(value)} contentStyle={{ borderRadius: '0.5rem', fontSize: '11px' }} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="w-full mt-3 space-y-1.5">
                  {expenseByCat.map((d, i) => (
                    <div key={d.name} className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <div className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: EXPENSE_COLORS[i % EXPENSE_COLORS.length] }} />
                        <span className="truncate">{d.name}</span>
                      </div>
                      <span className="font-medium shrink-0 ml-2">{formatBRL(d.value)}</span>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <p className="text-sm text-muted-foreground py-12">Nenhuma despesa no período.</p>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  function renderDespesas() {
    const expenses = periodTransactions.filter(t => t.type === 'expense' && t.status !== 'cancelled');
    const fixedList = expenses.filter(t => isFixedExpense(t.category, t.is_fixed));
    const variableList = expenses.filter(t => !isFixedExpense(t.category, t.is_fixed));
    const fixedTotal = fixedList.reduce((s, t) => s + Number(t.amount), 0);
    const variableTotal = variableList.reduce((s, t) => s + Number(t.amount), 0);
    const total = fixedTotal + variableTotal;
    const fixedPct = total > 0 ? (fixedTotal / total) * 100 : 0;
    const variablePct = total > 0 ? (variableTotal / total) * 100 : 0;

    function aggregate(list: Transaction[]) {
      const map: Record<string, { paid: number; pending: number; count: number }> = {};
      list.forEach(t => {
        const key = t.category;
        if (!map[key]) map[key] = { paid: 0, pending: 0, count: 0 };
        const amt = Number(t.amount);
        if (t.status === 'paid') map[key].paid += amt; else map[key].pending += amt;
        map[key].count += 1;
      });
      return Object.entries(map)
        .map(([cat, v]) => ({
          category: cat,
          label: getCategoryLabel(mergedCategories, cat),
          total: v.paid + v.pending,
          paid: v.paid,
          pending: v.pending,
          count: v.count,
        }))
        .sort((a, b) => b.total - a.total);
    }

    const fixedAgg = aggregate(fixedList);
    const variableAgg = aggregate(variableList);

    const monthRevenue = dreData.revenue;
    const fixedPctRevenue = monthRevenue > 0 ? (fixedTotal / monthRevenue) * 100 : 0;
    const variablePctRevenue = monthRevenue > 0 ? (variableTotal / monthRevenue) * 100 : 0;

    function CategoryList({ items, tone }: { items: ReturnType<typeof aggregate>; tone: 'fixed' | 'variable' }) {
      if (items.length === 0) {
        return <p className="text-sm text-muted-foreground py-6 text-center">Nenhuma despesa {tone === 'fixed' ? 'fixa' : 'variável'} no período.</p>;
      }
      const max = items[0].total || 1;
      const barColor = tone === 'fixed' ? 'bg-warning' : 'bg-destructive';
      return (
        <div className="space-y-3">
          {items.map(item => (
            <div key={item.category} className="space-y-1">
              <div className="flex items-center justify-between text-sm">
                <span className="font-medium">{item.label}</span>
                <span className="tabular-nums font-semibold">{formatBRL(item.total)}</span>
              </div>
              <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                <div className={`h-full ${barColor}`} style={{ width: `${(item.total / max) * 100}%` }} />
              </div>
              <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                <span>{item.count} lançamento{item.count !== 1 ? 's' : ''}</span>
                <span>
                  Pago {formatBRL(item.paid)} · Pendente {formatBRL(item.pending)}
                </span>
              </div>
            </div>
          ))}
        </div>
      );
    }

    return (
      <div className="space-y-4">
        {/* Resumo */}
        <div className="grid gap-3 sm:grid-cols-3">
          <Card>
            <CardContent className="p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Despesas Fixas</p>
              <p className="text-2xl font-bold font-display text-warning tabular-nums mt-1">{formatBRL(fixedTotal)}</p>
              <p className="text-[11px] text-muted-foreground">{fixedPct.toFixed(1)}% do total · {fixedPctRevenue.toFixed(1)}% da receita</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Despesas Variáveis</p>
              <p className="text-2xl font-bold font-display text-destructive tabular-nums mt-1">{formatBRL(variableTotal)}</p>
              <p className="text-[11px] text-muted-foreground">{variablePct.toFixed(1)}% do total · {variablePctRevenue.toFixed(1)}% da receita</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Total no Período</p>
              <p className="text-2xl font-bold font-display text-foreground tabular-nums mt-1">{formatBRL(total)}</p>
              <p className="text-[11px] text-muted-foreground">{expenses.length} lançamento{expenses.length !== 1 ? 's' : ''}</p>
            </CardContent>
          </Card>
        </div>

        {/* Barra comparativa */}
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm font-display">Composição Fixo vs Variável</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {total > 0 ? (
              <>
                <div className="flex h-3 rounded-full overflow-hidden bg-muted">
                  <div className="bg-warning" style={{ width: `${fixedPct}%` }} title={`Fixas ${fixedPct.toFixed(1)}%`} />
                  <div className="bg-destructive" style={{ width: `${variablePct}%` }} title={`Variáveis ${variablePct.toFixed(1)}%`} />
                </div>
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <div className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-warning" /> Fixas {fixedPct.toFixed(1)}%</div>
                  <div className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-destructive" /> Variáveis {variablePct.toFixed(1)}%</div>
                </div>
              </>
            ) : (
              <p className="text-sm text-muted-foreground text-center py-4">Sem despesas registradas no período.</p>
            )}
          </CardContent>
        </Card>

        {/* Categorias */}
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-display flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-warning" /> Custos Fixos
              </CardTitle>
              <p className="text-[10px] text-muted-foreground">Aluguel, salários, água/luz/internet, manutenção. Independem do volume de obras.</p>
            </CardHeader>
            <CardContent><CategoryList items={fixedAgg} tone="fixed" /></CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-display flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-destructive" /> Custos Variáveis
              </CardTitle>
              <p className="text-[10px] text-muted-foreground">Material, impostos, comissões, fretes, mão de obra extra. Crescem com a produção.</p>
            </CardHeader>
            <CardContent><CategoryList items={variableAgg} tone="variable" /></CardContent>
          </Card>
        </div>
      </div>
    );
  }


  function renderAVencer() {
    // SEMPRE global (todos os pendentes/vencidos, mesmo de meses anteriores)
    const upcoming = globalPending.all
      .slice()
      .sort((a, b) => (a.due_date || '9999').localeCompare(b.due_date || '9999'));
    const totalPendente = upcoming.reduce((s, t) => s + Number(t.amount), 0);
    const totalReceber = upcoming.filter(t => t.type === 'income').reduce((s, t) => s + Number(t.amount), 0);
    const totalPagar = upcoming.filter(t => t.type === 'expense').reduce((s, t) => s + Number(t.amount), 0);

    return (
      <div className="space-y-4">
        {/* Resumo */}
        <div className="grid gap-3 sm:grid-cols-3">
          <Card className="border-l-4 border-l-warning">
            <CardContent className="p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Total pendente</p>
              <p className="text-xl font-bold font-display mt-1">{formatBRL(totalPendente)}</p>
            </CardContent>
          </Card>
          <Card className="border-l-4 border-l-success">
            <CardContent className="p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">A receber</p>
              <p className="text-xl font-bold font-display text-success mt-1">{formatBRL(totalReceber)}</p>
            </CardContent>
          </Card>
          <Card className="border-l-4 border-l-destructive">
            <CardContent className="p-4">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">A pagar</p>
              <p className="text-xl font-bold font-display text-destructive mt-1">{formatBRL(totalPagar)}</p>
            </CardContent>
          </Card>
        </div>

        <Card className="border-0 shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-display flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-warning" /> Próximos vencimentos
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {upcoming.length === 0 ? (
              <div className="text-center py-16 px-4">
                <CheckCircle2 className="h-10 w-10 text-success/40 mx-auto mb-3" />
                <p className="text-sm text-muted-foreground">Tudo em dia! Nenhuma conta pendente.</p>
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {upcoming.map(tx => {
                  const isOverdue = tx.status === 'overdue' || (tx.due_date && tx.due_date < today);
                  const isIncome = tx.type === 'income';
                  const clientName = tx.client_id ? clients.find(c => c.id === tx.client_id)?.name : null;
                  const daysToDue = tx.due_date
                    ? Math.ceil((new Date(tx.due_date + 'T12:00:00').getTime() - new Date(today + 'T12:00:00').getTime()) / 86400000)
                    : null;
                  return (
                    <li
                      key={tx.id}
                      onClick={() => { setConfirmDelete(false); setActionTx(tx); }}
                      className={`flex flex-wrap sm:flex-nowrap items-center gap-3 px-4 sm:px-6 py-3.5 hover:bg-accent/40 transition-colors cursor-pointer ${isOverdue ? 'bg-destructive/5' : ''}`}
                    >
                      <div className={`h-11 w-11 rounded-full flex items-center justify-center shrink-0 ${
                        isOverdue ? 'bg-destructive/10 text-destructive' :
                        isIncome ? 'bg-success/10 text-success' : 'bg-warning/10 text-warning'
                      }`}>
                        {isOverdue ? <AlertTriangle className="h-5 w-5" /> : <Clock className="h-5 w-5" />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <Button variant="ghost" className="h-auto max-w-full justify-start p-0 text-left whitespace-normal text-sm font-medium hover:bg-transparent" onClick={(e) => { e.stopPropagation(); setConfirmDelete(false); setActionTx(tx); }}>
                          {tx.description}
                        </Button>
                        <p className="text-xs text-muted-foreground truncate">
                          {clientName ? `${clientName} • ` : ''}
                          {tx.due_date ? `Vence ${new Date(tx.due_date + 'T12:00:00').toLocaleDateString('pt-BR')}` : 'Sem vencimento'}
                          {daysToDue !== null && (
                            <span className={`ml-1 font-semibold ${isOverdue ? 'text-destructive' : daysToDue <= 3 ? 'text-warning' : ''}`}>
                              {isOverdue ? `(${Math.abs(daysToDue)}d atrasado)` : daysToDue === 0 ? '(hoje)' : `(em ${daysToDue}d)`}
                            </span>
                          )}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className={`text-sm font-bold ${isIncome ? 'text-success' : 'text-destructive'}`}>
                          {isIncome ? '+' : '−'} {formatBRL(getOpenValue(tx).toNumber())}
                        </p>
                        <Badge variant="outline" className={`text-[9px] mt-0.5 ${isIncome ? 'text-success border-success/30' : 'text-destructive border-destructive/30'}`}>
                          {isIncome ? 'Receber' : 'Pagar'}
                        </Badge>
                      </div>
                      <Button
                        size="sm"
                        className={`h-8 text-xs rounded-full ml-1 shrink-0 ${
                          isIncome ? 'bg-success hover:bg-success/90 text-success-foreground' : 'bg-destructive hover:bg-destructive/90 text-destructive-foreground'
                        }`}
                        onClick={(e) => { e.stopPropagation(); setConfirmDelete(false); setActionTx(tx); }}
                      >
                        Ações
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  function renderRecebidos() {
    const paid = transactions
      .filter(t => t.type === 'income' && t.status === 'paid')
      .sort((a, b) => (b.paid_date || b.date).localeCompare(a.paid_date || a.date));
    const periodPaid = paid.filter(t => isDateWithinRange(t.paid_date || t.date, period.start, period.end));
    const periodTotal = periodPaid.reduce((s, t) => s + Number(t.amount), 0);

    return (
      <div className="space-y-4">
        <Card className="border-0 shadow-sm bg-gradient-to-br from-success/10 via-success/5 to-transparent">
          <CardContent className="p-6 flex items-center justify-between">
            <div>
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Total recebido no período</p>
              <p className="text-3xl font-bold font-display text-success mt-1">{formatBRL(periodTotal)}</p>
              <p className="text-xs text-muted-foreground mt-1">{periodPaid.length} {periodPaid.length === 1 ? 'recebimento' : 'recebimentos'}</p>
            </div>
            <div className="h-14 w-14 rounded-2xl bg-success/15 flex items-center justify-center">
              <CheckCircle2 className="h-7 w-7 text-success" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-0 shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-display">Histórico de recebimentos</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {paid.length === 0 ? (
              <div className="text-center py-16 px-4">
                <CheckCircle2 className="h-10 w-10 text-muted-foreground/40 mx-auto mb-3" />
                <p className="text-sm text-muted-foreground">Nenhum recebimento registrado ainda.</p>
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {paid.map(tx => {
                  const clientName = tx.client_id ? clients.find(c => c.id === tx.client_id)?.name : null;
                  const dateStr = tx.paid_date || tx.date;
                  return (
                    <li key={tx.id} className="flex items-center gap-3 px-4 sm:px-6 py-3.5 hover:bg-accent/40 transition-colors">
                      <div className="h-11 w-11 rounded-full bg-success/10 text-success flex items-center justify-center shrink-0">
                        <CheckCircle2 className="h-5 w-5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">{tx.description}</p>
                        <p className="text-xs text-muted-foreground truncate">
                          {clientName ? `${clientName} • ` : ''}
                          Recebido em {new Date(dateStr + 'T12:00:00').toLocaleDateString('pt-BR')}
                          {tx.payment_method ? ` • ${tx.payment_method}` : ''}
                        </p>
                      </div>
                      <p className="text-sm font-bold text-success shrink-0">+ {formatBRL(Number(tx.amount))}</p>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  function renderRelatorio() {
    return (
      <Card>
        <CardHeader><CardTitle className="text-base font-display flex items-center gap-2"><FileBarChart className="h-5 w-5" /> Relatório de Lucro por Cliente</CardTitle></CardHeader>
        <CardContent>
          {clientProfitData.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-8">Nenhum lançamento vinculado a clientes ainda.</p>
          ) : (
            <>
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={clientProfitData.slice(0, 10)}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(220, 16%, 90%)" vertical={false} />
                  <XAxis dataKey="name" axisLine={false} tickLine={false} fontSize={11} />
                  <YAxis axisLine={false} tickLine={false} fontSize={11} tickFormatter={(v) => `${(v / 1000).toFixed(0)}k`} />
                  <Tooltip formatter={(value: number) => formatBRL(value)} contentStyle={{ borderRadius: '0.75rem' }} />
                  <Legend />
                  <Bar dataKey="income" name="Receita" fill="hsl(152, 60%, 42%)" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="totalExpense" name="Despesas" fill="hsl(0, 72%, 51%)" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="profit" name="Lucro" fill="hsl(28, 85%, 56%)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>

              <div className="mt-6 overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-border bg-muted/30">
                      <th className="px-3 py-2 text-left text-xs font-semibold uppercase text-muted-foreground">Cliente</th>
                      <th className="px-3 py-2 text-right text-xs font-semibold uppercase text-muted-foreground">Receita</th>
                      <th className="px-3 py-2 text-right text-xs font-semibold uppercase text-muted-foreground hidden sm:table-cell">Material</th>
                      <th className="px-3 py-2 text-right text-xs font-semibold uppercase text-muted-foreground hidden md:table-cell">Mão de obra</th>
                      <th className="px-3 py-2 text-right text-xs font-semibold uppercase text-muted-foreground hidden lg:table-cell">Frete</th>
                      <th className="px-3 py-2 text-right text-xs font-semibold uppercase text-muted-foreground hidden lg:table-cell">Outros</th>
                      <th className="px-3 py-2 text-right text-xs font-semibold uppercase text-muted-foreground">Lucro</th>
                      <th className="px-3 py-2 text-right text-xs font-semibold uppercase text-muted-foreground">Margem</th>
                    </tr>
                  </thead>
                  <tbody>
                    {clientProfitData.map((c) => (
                      <tr key={c.name} className="border-b last:border-0 hover:bg-muted/30">
                        <td className="px-3 py-2 text-sm font-medium">{c.name}</td>
                        <td className="px-3 py-2 text-sm text-right text-success">{formatBRL(c.income)}</td>
                        <td className="px-3 py-2 text-sm text-right text-destructive hidden sm:table-cell">{formatBRL(c.material)}</td>
                        <td className="px-3 py-2 text-sm text-right text-destructive hidden md:table-cell">{formatBRL(c.labor)}</td>
                        <td className="px-3 py-2 text-sm text-right text-destructive hidden lg:table-cell">{formatBRL(c.transport)}</td>
                        <td className="px-3 py-2 text-sm text-right text-destructive hidden lg:table-cell">{formatBRL(c.fuel + c.food + c.other)}</td>
                        <td className={`px-3 py-2 text-sm text-right font-bold ${c.profit >= 0 ? 'text-success' : 'text-destructive'}`}>{formatBRL(c.profit)}</td>
                        <td className="px-3 py-2 text-sm text-right">
                          <div className="inline-flex items-center gap-1 justify-end">
                            <span>{c.margin.toFixed(1)}%</span>
                            {c.noCostsLinked && (
                              <span title="Não há custos de materiais ou mão de obra vinculados a este projeto. Vincule despesas no lançamento para refletir a margem real.">
                                <AlertTriangle className="h-3.5 w-3.5 text-warning" />
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    );
  }

  function renderContas() {
    return (
      <div className="space-y-4">
        <div className="flex gap-2 flex-wrap">
          <Button disabled={!canCreate} className="gradient-primary border-0 text-primary-foreground" onClick={() => { setEditingBankId(null); setBankForm({ name: '', bank_name: '', account_type: 'corrente', agency: '', account_number: '', initial_balance: 0, current_balance: 0, color: '#3B82F6' }); setBankDialogOpen(true); }}>
            <Building2 className="h-4 w-4 mr-2" /> Nova Conta
          </Button>
          <Button disabled={!canCreate} variant="outline" onClick={() => setTransferDialogOpen(true)}>
            <ArrowRightLeft className="h-4 w-4 mr-2" /> Transferir
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">Movimentos de <span className="capitalize font-semibold">{periodLabel}</span> por conta</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {bankAccountsWithBalance.map(acc => (
            <Card key={acc.id} className="border-l-4 hover:shadow-md transition-shadow" style={{ borderLeftColor: acc.color }}>
              <CardContent className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold truncate">
                      {acc.name}
                      {acc.is_main && <span className="ml-1.5 text-[10px] bg-primary/15 text-primary rounded px-1.5 py-0.5 font-bold">Principal</span>}
                    </p>
                    <p className="text-xs text-muted-foreground truncate">
                      {acc.bank_name || acc.account_type}{acc.agency ? ` • Ag: ${acc.agency}` : ''}{acc.account_number ? ` • CC: ${acc.account_number}` : ''}
                    </p>
                  </div>
                </div>
                <p className="text-2xl font-bold font-display text-gold tabular-nums">{formatBRL(acc.current_balance)}</p>
                <p className="text-[10px] text-muted-foreground -mt-2">saldo atual</p>
                {(() => {
                  const m = accountPeriodMoves[acc.id] || { opening: 0, inc: 0, exp: 0, closing: 0 };
                  return (
                    <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs border-t border-border pt-2">
                      <span className="text-muted-foreground">Início do período</span><span className="text-right tabular-nums">{formatBRL(m.opening)}</span>
                      <span className="text-muted-foreground">Entradas</span><span className="text-right tabular-nums text-success">{formatBRL(m.inc)}</span>
                      <span className="text-muted-foreground">Saídas</span><span className="text-right tabular-nums text-destructive">{formatBRL(m.exp)}</span>
                      <span className="font-semibold">Fim do período</span><span className={`text-right tabular-nums font-semibold ${m.closing >= 0 ? '' : 'text-destructive'}`}>{formatBRL(m.closing)}</span>
                    </div>
                  );
                })()}
                <div className="flex gap-2 pt-2 border-t border-border">
                  <Button disabled={!canEdit} size="sm" variant="outline" className="flex-1 h-8 text-xs" onClick={() => openEditBank(acc)}>
                    <Pencil className="h-3.5 w-3.5 mr-1.5" /> Editar
                  </Button>
                  <Button disabled={!canDelete} size="sm" variant="outline" className="flex-1 h-8 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive border-destructive/30" onClick={() => deleteBankConfirm(acc.id)}>
                    <Trash2 className="h-3.5 w-3.5 mr-1.5" /> Excluir
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
          {bankAccounts.length === 0 && (
            <Card className="col-span-full border-dashed">
              <CardContent className="p-8 text-center text-muted-foreground text-sm">
                Nenhuma conta bancária cadastrada. Clique em "Nova Conta" para começar.
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    );
  }

  const tabs: { id: Section; label: string; icon: typeof Plus; hint: string }[] = [
    { id: 'home', label: 'Visão Geral', icon: Wallet, hint: 'Resumo do caixa, entradas, saídas e alertas' },
    { id: 'fluxo', label: 'Fluxo de Caixa', icon: TrendingUp, hint: 'Saldo previsto para os próximos meses' },
    { id: 'obras', label: 'Lucro por Obra', icon: FileBarChart, hint: 'Contrato, recebido, custo real e lucro de cada obra' },
    { id: 'dre', label: 'DRE', icon: BarChart3, hint: 'Resultado da empresa no período' },
    { id: 'vencer', label: 'A Receber / Pagar', icon: Clock, hint: 'Contas em aberto, histórico e recibos' },
    { id: 'lancamentos', label: 'Lançamentos', icon: Receipt, hint: 'Todas as entradas e saídas' },
    { id: 'despesas', label: 'Despesas', icon: PieChartIcon, hint: 'Para onde vai o dinheiro' },
    { id: 'contas', label: 'Bancos', icon: Building2, hint: 'Saldo por conta e transferências' },
    { id: 'marcos', label: 'Parcelas de Obra', icon: Milestone, hint: 'Parcelas ligadas às etapas de produção' },
    { id: 'colaboradores', label: 'Colaboradores', icon: Users, hint: 'Horas e diárias a pagar' },
    { id: 'relatorio', label: 'Por Cliente', icon: FileBarChart, hint: 'Lucro por cliente' },
  ];
  const tourSteps: TourStep[] = [
    { target: 'fin-tabs', title: 'Navegue pelas áreas', text: 'Cada aba é uma parte do financeiro. Tudo se atualiza sozinho quando algo muda no sistema.' },
    { target: 'fin-period', title: 'Escolha o período', text: 'Selecione o mês/ano ou um intervalo. Os números das abas seguem esse período.' },
    { target: 'fin-new', title: 'Lance entradas e saídas', text: 'Use "Novo Lançamento" para registrar receitas, despesas, fixas e parceladas.' },
    { target: 'fin-tab-home', title: 'Visão Geral', text: 'Saldo real disponível, o que entrou, o que saiu e alertas de vencidos.', onEnter: () => setActiveSection('home') },
    { target: 'fin-tab-fluxo', title: 'Fluxo de Caixa', text: 'Mostra como seu saldo vai ficar nos próximos meses e avisa se ficar negativo.', onEnter: () => setActiveSection('fluxo') },
    { target: 'fin-tab-obras', title: 'Lucro por Obra', text: 'Veja quanto cada obra fechada rendeu de verdade, quanto já recebeu e quanto falta.', onEnter: () => setActiveSection('obras') },
    { target: 'fin-tab-vencer', title: 'Dar baixa em contas', text: 'Em "A Receber / Pagar" marque como pago ou registre um pagamento parcial.', onEnter: () => setActiveSection('vencer') },
    { target: 'fin-tab-vencer', title: 'Histórico e recibos', text: 'Dentro de "A Receber / Pagar", escolha "Histórico e recibos" para consultar pagamentos por orçamento e imprimir o recibo para o cliente.', onEnter: () => setActiveSection('vencer') },
    { target: 'fin-help', title: 'Rever este guia', text: 'Clique em "Como usar" sempre que quiser ver este passo a passo de novo.', onEnter: () => setActiveSection('home') },
  ];

  return (
    <motion.div ref={pageRef} variants={containerVariants} initial="hidden" animate="visible" className="space-y-5">
      <FinanceTour steps={tourSteps} open={tour.open} onClose={tour.close} />
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex items-start gap-3">
          <div>
            <h1 className="text-2xl font-bold font-display">Financeiro</h1>
            <p className="text-muted-foreground text-sm mt-1">{tabs.find(t => t.id === activeSection)?.hint}</p>
            <p className="text-xs text-muted-foreground mt-1">Período analisado: <span className="capitalize">{periodLabel}</span> · atualizado em tempo real</p>
          </div>
          <Button data-tour="fin-help" variant="outline" size="sm" className="ml-auto lg:ml-2" onClick={tour.start}>
            <HelpCircle className="h-4 w-4 mr-1" /> Como usar
          </Button>
        </div>
        <div className="flex flex-wrap gap-2 items-end justify-end">
          <div data-tour="fin-period" className="grid gap-2 grid-cols-2 sm:grid-cols-4">
            <div className="space-y-2">
              <Label htmlFor="finance-filter-mode">Filtro</Label>
              <Select value={periodMode} onValueChange={(value: PeriodFilterMode) => setPeriodMode(value)}>
                <SelectTrigger id="finance-filter-mode" className="w-full sm:w-[120px]"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="month">Mês</SelectItem>
                  <SelectItem value="year">Ano inteiro</SelectItem>
                  <SelectItem value="custom">Período</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {periodMode === 'year' ? (
              <div className="space-y-2">
                <Label htmlFor="finance-year-only">Ano</Label>
                <Select value={selectedYear} onValueChange={setSelectedYear}>
                  <SelectTrigger id="finance-year-only" className="w-full sm:w-[110px]"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {yearOptions.map((year) => (
                      <SelectItem key={year} value={year}>{year}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : periodMode === 'month' ? (
              <>
                <div className="space-y-2">
                  <Label htmlFor="finance-month">Mês</Label>
                  <Select value={selectedMonth} onValueChange={setSelectedMonth}>
                    <SelectTrigger id="finance-month" className="w-full sm:w-[140px]"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {monthOptions.map((month) => (
                        <SelectItem key={month.value} value={month.value}>{month.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="finance-year">Ano</Label>
                  <Select value={selectedYear} onValueChange={setSelectedYear}>
                    <SelectTrigger id="finance-year" className="w-full sm:w-[110px]"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {yearOptions.map((year) => (
                        <SelectItem key={year} value={year}>{year}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </>
            ) : (
              <>
                <div className="space-y-2">
                  <Label htmlFor="finance-start">Início</Label>
                  <Input id="finance-start" type="date" value={customStart} max={customEnd || undefined} onChange={e => setCustomStart(e.target.value)} className="w-full sm:w-[150px]" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="finance-end">Fim</Label>
                  <Input id="finance-end" type="date" value={customEnd} min={customStart || undefined} onChange={e => setCustomEnd(e.target.value)} className="w-full sm:w-[150px]" />
                </div>
              </>
            )}
          </div>

          <Button variant="outline" onClick={() => setReportOpen(true)}>
            <FileBarChart className="h-4 w-4 mr-2" /> Relatório
          </Button>
          <Button disabled={!canCreate} data-tour="fin-new" className="gradient-primary shadow-primary border-0" onClick={() => setDialogOpen(true)}>
            <Plus className="h-4 w-4 mr-2" /> Novo Lançamento
          </Button>
        </div>
      </div>

      {/* Mobile/tablet: abas horizontais */}
      <div data-tour="fin-tabs" className="lg:hidden sticky top-0 z-20 -mx-4 px-4 py-2 bg-background/90 backdrop-blur border-b border-border/60">
        <div className="flex gap-1 overflow-x-auto no-scrollbar">
          {tabs.map((t) => {
            const active = activeSection === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setActiveSection(t.id)}
                className={`shrink-0 inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-medium transition-colors ${active ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}
              >
                <t.icon className="h-4 w-4" />{t.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className={`lg:flex lg:gap-5 lg:items-start ${finSide === 'right' ? 'lg:flex-row-reverse' : ''}`}>
        {/* Desktop: cards laterais */}
        <aside className="hidden lg:block w-60 shrink-0 sticky top-0 space-y-1.5">
          <div className="flex items-center justify-between px-1 pb-1">
            <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">Áreas</span>
            <button
              onClick={() => setFinSide(finSide === 'left' ? 'right' : 'left')}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
              title="Trocar lado"
            >
              <ArrowRightLeft className="h-3 w-3" /> {finSide === 'left' ? 'Para direita' : 'Para esquerda'}
            </button>
          </div>
          {tabs.map((t) => {
            const active = activeSection === t.id;
            return (
              <button
                key={t.id}
                data-tour={`fin-tab-${t.id}`}
                onClick={() => setActiveSection(t.id)}
                className={`w-full text-left flex items-start gap-3 rounded-xl border px-3 py-2.5 transition-all ${active ? 'border-primary/60 bg-primary/10 shadow-sm' : 'border-border bg-card hover:border-primary/40 hover:bg-muted/50'}`}
              >
                <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${active ? 'gradient-gold text-primary-foreground' : 'bg-muted text-muted-foreground'}`}>
                  <t.icon className="h-4 w-4" />
                </span>
                <span className="min-w-0">
                  <span className={`block text-sm font-semibold ${active ? 'text-foreground' : 'text-foreground/85'}`}>{t.label}</span>
                  <span className="block text-[11px] leading-snug text-muted-foreground line-clamp-2">{t.hint}</span>
                </span>
              </button>
            );
          })}
        </aside>

        <div className="flex-1 min-w-0 space-y-5">
      {overdueItems.length > 0 && activeSection === 'home' && (
        <motion.div variants={itemVariants}>
          <Card className="border-destructive/50 bg-destructive/5 cursor-pointer" onClick={() => setActiveSection('vencer')}>
            <CardContent className="p-4 flex items-center gap-3">
              <AlertTriangle className="h-5 w-5 text-destructive shrink-0" />
              <div className="flex-1">
                <p className="text-sm font-semibold text-destructive">{overdueItems.length} conta(s) vencida(s)!</p>
                <p className="text-xs text-muted-foreground">Total: {formatBRL(overdueItems.reduce((s, t) => s + Number(t.amount), 0))}</p>
              </div>
            </CardContent>
          </Card>
        </motion.div>
      )}

      <motion.div
        key={activeSection}
        variants={containerVariants}
        initial="hidden"
        animate="visible"
        className="space-y-6"
      >
        <ErrorBoundary resetKey={activeSection}>
          {renderSection()}
        </ErrorBoundary>
      </motion.div>
        </div>
      </div>

      <FinancialReportDialog
        open={reportOpen}
        onOpenChange={setReportOpen}
        transactions={transactions as any}
        categoryLabel={reportCatLabel}
        clientName={reportClientName}
        companyName={company?.name || 'Marcenaria PRO'}
        loading={loading}
      />

      {/* Dialogs */}
      <Dialog open={!!actionTx} onOpenChange={(open) => { if (!open) { setActionTx(null); setConfirmDelete(false); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{confirmDelete ? 'Excluir lançamento?' : 'Ações do lançamento'}</DialogTitle>
          </DialogHeader>
          {actionTx && (
            <div className="space-y-4">
              <p className="text-sm font-medium break-words">{actionTx.description}</p>
              <p className="text-sm text-muted-foreground">Saldo em aberto: <span className="font-semibold text-foreground">{formatBRL(getOpenValue(actionTx).toNumber())}</span></p>
              {confirmDelete ? (
                <>
                  <p className="text-sm text-muted-foreground">Esta ação remove o lançamento. Lançamentos com histórico de pagamentos não podem ser excluídos.</p>
                  <div className="flex justify-end gap-2">
                    <Button variant="outline" onClick={() => setConfirmDelete(false)}>Voltar</Button>
                    <Button variant="destructive" disabled={!canDelete} onClick={async () => { await deleteTransaction(actionTx.id); setActionTx(null); setConfirmDelete(false); }}>Confirmar exclusão</Button>
                  </div>
                </>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Button disabled={!canEdit} onClick={() => { setPaymentMode('full'); setPaymentTx(actionTx); setActionTx(null); }}><CheckCircle2 className="h-4 w-4 mr-2" />Pagamento total</Button>
                  <Button variant="outline" disabled={!canEdit} onClick={() => { setPaymentMode('custom'); setPaymentTx(actionTx); setActionTx(null); }}><DollarSign className="h-4 w-4 mr-2" />Pagamento parcial</Button>
                  <Button variant="outline" disabled={!canEdit} onClick={() => { openEditTransaction(actionTx); setActionTx(null); }}><Pencil className="h-4 w-4 mr-2" />Editar</Button>
                  <Button variant="outline" className="text-destructive" disabled={!canDelete} onClick={() => setConfirmDelete(true)}><Trash2 className="h-4 w-4 mr-2" />Excluir</Button>
                  <Button variant="ghost" className="sm:col-span-2" onClick={() => { setDetailTx(actionTx); setActionTx(null); }}><Receipt className="h-4 w-4 mr-2" />Ver detalhes e histórico</Button>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
      <TransactionDialog
        open={dialogOpen && (editingTransaction ? canEdit : canCreate)}
        onOpenChange={(o) => { setDialogOpen(o); if (!o) setEditingTransaction(null); }}
        userId={user?.id ?? ''}
        clients={clients}
        bankAccounts={bankAccountsWithBalance}
        budgets={budgetsList}
        onSaved={fetchAll}
        editTransaction={editingTransaction}
      />

      <ReceivableDetailDialog
        open={!!detailTx}
        onOpenChange={(o) => { if (!o) setDetailTx(null); }}
        selectedTx={detailTx}
        allTransactions={transactions}
        clients={clients}
        budgets={budgetsList}
        onMarkPaid={(id) => {
          if (!canEdit) return;
          const tx = transactions.find(t => t.id === id);
          if (tx) setPaymentTx(tx);
          setDetailTx(null);
        }}
      />

      <PartialPaymentDialog
        open={!!paymentTx}
        onOpenChange={(o) => { if (!o) { setPaymentTx(null); setPaymentMode('full'); } }}
        transaction={paymentTx as any}
        initialMode={paymentMode}
        bankAccounts={bankAccountsWithBalance}
        onSaved={fetchAll}
      />


      <Dialog open={bankDialogOpen} onOpenChange={(o) => { setBankDialogOpen(o); if (!o) { setEditingBankId(null); setBankForm({ name: '', bank_name: '', account_type: 'corrente', agency: '', account_number: '', initial_balance: 0, current_balance: 0, color: '#3B82F6' }); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle className="font-display">{editingBankId ? 'Editar Conta Bancária' : 'Nova Conta Bancária'}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2"><Label>Nome da Conta *</Label><Input value={bankForm.name} onChange={e => setBankForm({ ...bankForm, name: e.target.value })} placeholder="Ex: Conta Principal PJ" /></div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2"><Label>Banco</Label><Input value={bankForm.bank_name} onChange={e => setBankForm({ ...bankForm, bank_name: e.target.value })} placeholder="Ex: Itaú" /></div>
              <div className="space-y-2"><Label>Tipo</Label>
                <Select value={bankForm.account_type} onValueChange={v => setBankForm({ ...bankForm, account_type: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="corrente">Corrente</SelectItem>
                    <SelectItem value="poupanca">Poupança</SelectItem>
                    <SelectItem value="investimento">Investimento</SelectItem>
                    <SelectItem value="caixa">Caixa</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2"><Label>Agência</Label><Input value={bankForm.agency} onChange={e => setBankForm({ ...bankForm, agency: e.target.value })} placeholder="0001" /></div>
              <div className="space-y-2"><Label>Nº Conta</Label><Input value={bankForm.account_number} onChange={e => setBankForm({ ...bankForm, account_number: e.target.value })} placeholder="12345-6" /></div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2"><Label>{editingBankId ? 'Saldo Inicial (histórico)' : 'Saldo Inicial'}</Label><CurrencyInput value={bankForm.initial_balance} onChange={v => setBankForm({ ...bankForm, initial_balance: v, ...(editingBankId ? {} : { current_balance: v }) })} /></div>
              <div className="space-y-2"><Label>Cor</Label><Input type="color" value={bankForm.color} onChange={e => setBankForm({ ...bankForm, color: e.target.value })} className="h-10" /></div>
            </div>
            {editingBankId && (
              <div className="rounded-lg border border-border bg-muted/30 p-3">
                <Label>Saldo calculado em tempo real</Label>
                <p className="text-xl font-bold font-display text-gold tabular-nums mt-1">
                  {formatBRL(accountBalances[editingBankId] ?? bankForm.initial_balance)}
                </p>
                <p className="text-[10px] text-muted-foreground mt-1">Saldo inicial + entradas pagas − saídas pagas.</p>
              </div>
            )}
            <Button className="w-full gradient-primary shadow-primary border-0" onClick={handleSaveBank}>
              {editingBankId ? 'Salvar Alterações' : 'Cadastrar Conta'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={transferDialogOpen} onOpenChange={setTransferDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle className="font-display">Transferência entre Contas</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2"><Label>Conta de Origem</Label>
              <Select value={transferForm.from_account_id} onValueChange={v => setTransferForm({ ...transferForm, from_account_id: v })}>
                <SelectTrigger><SelectValue placeholder="Selecionar" /></SelectTrigger>
                <SelectContent>{bankAccountsWithBalance.map(a => <SelectItem key={a.id} value={a.id}>{a.name} — {formatBRL(a.current_balance)}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-2"><Label>Conta de Destino</Label>
              <Select value={transferForm.to_account_id} onValueChange={v => setTransferForm({ ...transferForm, to_account_id: v })}>
                <SelectTrigger><SelectValue placeholder="Selecionar" /></SelectTrigger>
                <SelectContent>{bankAccountsWithBalance.map(a => <SelectItem key={a.id} value={a.id}>{a.name} — {formatBRL(a.current_balance)}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-2"><Label>Valor</Label><CurrencyInput value={transferForm.amount} onChange={v => setTransferForm({ ...transferForm, amount: v })} /></div>
            <div className="space-y-2"><Label>Descrição</Label><Input value={transferForm.description} onChange={e => setTransferForm({ ...transferForm, description: e.target.value })} placeholder="Motivo" /></div>
            <Button className="w-full gradient-primary shadow-primary border-0" onClick={handleTransfer}><ArrowRightLeft className="h-4 w-4 mr-2" /> Transferir</Button>
          </div>
        </DialogContent>
      </Dialog>
    </motion.div>
  );
}
