# Fase 3 — Segurança e rastreabilidade

- [x] Proteger recebimentos com autenticação, autorização, validação de saldo, bloqueio de concorrência e idempotência.
- [x] Preservar histórico de pagamentos e identificar o operador sem alterar registros existentes.
- [x] Exigir login e validar entradas na IA executiva e apresentação financeira.
- [x] Aplicar permissões nas páginas, menus e operações financeiras; preservar Sócio como leitura financeira.
- [x] Executar 19 testes e verificar navegação autenticada e rejeições de segurança.

Limite da verificação: nenhum pagamento real foi registrado para não alterar os registros financeiros; concorrência e persistência de pagamentos novos precisam de ambiente isolado de testes.
# Fase 4 — Projetos com ambientes

- [x] Ambientes por orçamento (nome, valor, etapa, prazo), importação dos itens e atualização em tempo real.

# Orçamento IA — Continuação
- [x] Salvar análise completa, parâmetros e preço integral da IA; preservar ao reabrir e editar.
- [x] Unificar materiais e ferragens no projeto e na proposta, sem preços de insumos somados à venda.
- [x] Testar persistência, valor e proposta no navegador: orçamento existente e rascunho temporário removido após teste; quatro testes automáticos passaram.

Limites: análises antigas que nunca foram gravadas não podem ser recuperadas; anexos preservam identificação, não os arquivos originais. A geração externa da IA não foi repetida nesta conferência.

# Fase 5 — Dados extras do cliente
- [x] Adicionar WhatsApp, região, origem, observações e opção de arquivar/reativar no cadastro de clientes, com filtros e exportação Excel.

# Fase 6 — Documentos e fotos
- [ ] Criar armazenamento privado e registros vinculados ao cliente e/ou à obra, com categorias e controle de acesso por empresa.
- [ ] Permitir enviar, visualizar, baixar e excluir arquivos, com busca e filtros por tipo.
- [ ] Integrar a biblioteca às telas de Clientes e Orçamentos e validar o fluxo no navegador.

# Financeiro — Navegação e clareza
- [x] Reunir parcelas de obra em A Receber / Pagar e análise por cliente em Lucro por Obra.
- [x] Simplificar indicadores, distinguir DRE de caixa e mostrar valores originais, pagos e restantes.
- [x] Adicionar filtros de contas e acesso compacto a todas as áreas, preservando pagamentos.
- [x] Conferir navegação autenticada grande/compacta, filtros, abas reunidas e atalhos; 35 testes passaram sem modificar registros.
