import { useState, useMemo } from 'react'
import { useParams, Navigate } from 'react-router-dom'
import {
  Plus, Wallet, Receipt, DollarSign, TrendingUp,
  Check, Trash2, Layers, Calculator, CalendarClock, Pencil, CalendarRange, Search,
} from 'lucide-react'
import { api, clientName, logAudit } from '../data/api.js'
import { useCollections } from '../hooks/useSupabase.js'
import { useAuth } from '../auth/AuthContext.jsx'
import { BRL, fmtDate, isOverdue, todayISO, uid } from '../lib/format.js'
import {
  PageHead, Card, CardHead, Btn, Badge, Stat, Field,
  EmptyState, Modal, Segmented, useToast, StatusBadge,
} from '../components/ui.jsx'

// ---------- Categorias ----------
const CAT_RECEBER = [
  { value: 'mensalidade', label: 'Mensalidade' },
  { value: 'instalacao', label: 'Instalação' },
]
const CAT_TONE = {
  mensalidade: 'blue', instalacao: 'purple',
  fornecedores: 'amber', telecom: 'blue', estrutura: 'gray', pessoal: 'purple',
  logistica: 'green', insumos: 'amber', marketing: 'red', administrativo: 'gray',
}
const catLabel = (v) => {
  const all = [...CAT_RECEBER]
  return all.find((c) => c.value === v)?.label || (v ? v[0].toUpperCase() + v.slice(1) : '—')
}

// Vencido = ainda não pago e com vencimento no passado.
const isVencido = (x) => x.status !== 'pago' && isOverdue(x.vencimento)

function StatusFin({ item }) {
  if (isVencido(item)) return <Badge tone="red" dot>Vencido</Badge>
  return <StatusBadge status={item.status} />
}

const emptyReceber = () => ({ id: null, clientId: '', descricao: '', categoria: 'mensalidade', valor: '', vencimento: todayISO(), prazoMeses: '1' })
const emptyPagar = () => ({ id: null, descricao: '', fornecedorId: '', valor: '', vencimento: todayISO() })

export default function Financeiro() {
  const { db, refetch } = useCollections(['contasReceber', 'contasPagar', 'fornecedores', 'clients'])
  const { user } = useAuth()
  const toast = useToast()

  // Aba vem da rota (menu lateral separado: Contas a Receber / Contas a Pagar).
  const { tab } = useParams()
  const [fStatus, setFStatus] = useState('todos')
  const [dataIni, setDataIni] = useState('')
  const [dataFim, setDataFim] = useState('')
  const [busca, setBusca] = useState('')

  const [openR, setOpenR] = useState(false)
  const [openP, setOpenP] = useState(false)
  const [formR, setFormR] = useState(emptyReceber)
  const [formP, setFormP] = useState(emptyPagar)

  const setR = (patch) => setFormR((f) => ({ ...f, ...patch }))
  const setP = (patch) => setFormP((f) => ({ ...f, ...patch }))

  // ---------- KPIs ----------
  const k = useMemo(() => {
    const cr = db.contasReceber || []
    const cp = db.contasPagar || []
    const month = todayISO().slice(0, 7)
    const aberto = (arr) => arr.filter((x) => x.status !== 'pago').reduce((s, x) => s + (x.valor || 0), 0)
    const receberAberto = aberto(cr)
    const pagarAberto = aberto(cp)
    const recebidoMes = cr
      .filter((x) => x.status === 'pago' && (x.pagoEm || '').slice(0, 7) === month)
      .reduce((s, x) => s + (x.valor || 0), 0)
    return { receberAberto, pagarAberto, saldo: receberAberto - pagarAberto, recebidoMes }
  }, [db])

  // ---------- Listas filtradas (busca + status + período), ordenadas por vencimento ----------
  const fornNome = (id) => {
    const f = (db.fornecedores || []).find((x) => x.id === id)
    return f ? (f.nomeFantasia || f.razaoSocial || '') : ''
  }
  const aplicaFiltros = (arr, texto) => {
    const term = busca.trim().toLowerCase()
    return arr.filter((x) => {
      const v = String(x.vencimento || '').slice(0, 10)
      if (dataIni && v < dataIni) return false
      if (dataFim && v > dataFim) return false
      if (term && !texto(x).toLowerCase().includes(term)) return false
      if (fStatus === 'pago') return x.status === 'pago'
      if (fStatus === 'aberto') return x.status !== 'pago' && !isVencido(x)
      if (fStatus === 'vencido') return isVencido(x)
      return true
    }).sort((a, b) => String(a.vencimento || '').localeCompare(String(b.vencimento || '')))
  }
  const listReceber = useMemo(
    () => aplicaFiltros(db.contasReceber || [], (x) => `${clientName(x.clientId)} ${x.descricao || ''}`),
    [db, fStatus, dataIni, dataFim, busca],
  )
  const listPagar = useMemo(
    () => aplicaFiltros(db.contasPagar || [], (x) => `${x.descricao || ''} ${fornNome(x.fornecedorId)}`),
    [db, fStatus, dataIni, dataFim, busca],
  )

  // Totais por categoria nas contas a receber
  const totaisReceberCat = useMemo(() => {
    const map = {}
    ;(db.contasReceber || []).forEach((c) => {
      const cat = c.categoria || 'outros'
      map[cat] = (map[cat] || 0) + (c.valor || 0)
    })
    return Object.entries(map).sort((a, b) => b[1] - a[1])
  }, [db.contasReceber])
  const totalReceberGeral = useMemo(() => (db.contasReceber || []).reduce((s, c) => s + (c.valor || 0), 0), [db.contasReceber])

  // ---------- Ações ----------
  const marcarPago = async (coll, item) => {
    try {
      await api[coll].update(item.id, { status: 'pago', pagoEm: todayISO() })
      logAudit(user.id, 'baixar', coll === 'contasReceber' ? 'conta a receber' : 'conta a pagar', `${item.descricao} · ${BRL(item.valor)}`)
      toast('Baixa registrada com sucesso')
      refetch()
    } catch (e) {
      toast('Erro: ' + e.message, 'error')
    }
  }
  const excluir = async (coll, item, entidade) => {
    try {
      await api[coll].remove(item.id)
      logAudit(user.id, 'excluir', entidade, item.descricao)
      toast('Lançamento removido')
      refetch()
    } catch (e) {
      toast('Erro: ' + e.message, 'error')
    }
  }

  // Edição de lançamentos existentes (pré-preenche o modal).
  const editarReceber = (c) => {
    setFormR({ id: c.id, clientId: c.clientId || '', descricao: c.descricao || '', categoria: c.categoria || 'mensalidade', valor: String(c.valor ?? ''), vencimento: (c.vencimento || todayISO()).slice(0, 10), prazoMeses: '1' })
    setOpenR(true)
  }
  const editarPagar = (c) => {
    setFormP({ id: c.id, descricao: c.descricao || '', fornecedorId: c.fornecedorId || '', valor: String(c.valor ?? ''), vencimento: (c.vencimento || todayISO()).slice(0, 10) })
    setOpenP(true)
  }

  const salvarReceber = async () => {
    if (!formR.clientId) { toast('Selecione o cliente', 'error'); return }
    if (!formR.descricao.trim()) { toast('Informe a descrição', 'error'); return }
    const valor = +formR.valor
    if (!valor || valor <= 0) { toast('Informe um valor válido', 'error'); return }
    const prazo = Number(formR.prazoMeses) || 1
    try {
      if (formR.id) {
        await api.contasReceber.update(formR.id, {
          clientId: formR.clientId, descricao: formR.descricao.trim(),
          categoria: formR.categoria, valor, vencimento: formR.vencimento,
        })
        logAudit(user.id, 'editar', 'conta a receber', `${formR.descricao.trim()} · ${BRL(valor)}`)
        toast('Conta a receber atualizada')
      } else if (prazo > 1) {
        const valorParcela = +(valor / prazo).toFixed(2)
        const diff = +(valor - valorParcela * prazo).toFixed(2)
        const rows = []
        for (let i = 0; i < prazo; i++) {
          const d = new Date(formR.vencimento || todayISO())
          d.setMonth(d.getMonth() + i)
          const venc = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-10`
          rows.push({
            id: uid('cr'),
            clientId: formR.clientId,
            descricao: `${formR.descricao.trim()} — parcela ${i + 1}/${prazo}`,
            categoria: formR.categoria,
            valor: i === 0 ? +(valorParcela + diff).toFixed(2) : valorParcela,
            vencimento: venc,
            status: 'aberto',
          })
        }
        await api.contasReceber.insertMany(rows)
        logAudit(user.id, 'criar', 'conta a receber', `${formR.descricao.trim()} · ${prazo}x ${BRL(valorParcela)}`)
        toast(`${prazo} parcelas geradas com sucesso`)
      } else {
        await api.contasReceber.insert({
          id: uid('cr'), clientId: formR.clientId, descricao: formR.descricao.trim(),
          categoria: formR.categoria, valor, vencimento: formR.vencimento, status: 'aberto',
        })
        logAudit(user.id, 'criar', 'conta a receber', `${formR.descricao.trim()} · ${BRL(valor)}`)
        toast('Conta a receber adicionada')
      }
      setOpenR(false)
      setFormR(emptyReceber())
      refetch()
    } catch (e) {
      toast('Erro: ' + e.message, 'error')
    }
  }

  const salvarPagar = async () => {
    if (!formP.fornecedorId) { toast('Informe o fornecedor', 'error'); return }
    if (!formP.descricao.trim()) { toast('Informe a descrição', 'error'); return }
    const valor = +formP.valor
    if (!valor || valor <= 0) { toast('Informe um valor válido', 'error'); return }
    try {
      if (formP.id) {
        await api.contasPagar.update(formP.id, {
          descricao: formP.descricao.trim(), fornecedorId: formP.fornecedorId,
          valor, vencimento: formP.vencimento,
        })
        logAudit(user.id, 'editar', 'conta a pagar', `${formP.descricao.trim()} · ${BRL(valor)}`)
        toast('Conta a pagar atualizada')
      } else {
        await api.contasPagar.insert({
          id: uid('cp'), descricao: formP.descricao.trim(), fornecedorId: formP.fornecedorId,
          valor, vencimento: formP.vencimento, status: 'aberto',
        })
        logAudit(user.id, 'criar', 'conta a pagar', `${formP.descricao.trim()} · ${BRL(valor)}`)
        toast('Conta a pagar adicionada')
      }
      setOpenP(false)
      setFormP(emptyPagar())
      refetch()
    } catch (e) {
      toast('Erro: ' + e.message, 'error')
    }
  }

  const excluirPagar = async (item) => {
    try {
      await api.contasPagar.remove(item.id)
      logAudit(user.id, 'excluir', 'conta a pagar', item.descricao)
      toast('Lançamento removido')
      refetch()
    } catch (e) {
      toast('Erro: ' + e.message, 'error')
    }
  }

  const statusOptions = [
    { value: 'todos', label: 'Todos' },
    { value: 'aberto', label: 'Em aberto' },
    { value: 'vencido', label: 'Vencidos' },
    { value: 'pago', label: 'Pagos' },
  ]

  if (tab !== 'receber' && tab !== 'pagar') return <Navigate to="/financeiro/receber" replace />

  const filtroPeriodo = (
    <div className="flex gap-8 wrap" style={{ alignItems: 'flex-end' }}>
      <Field label="Buscar">
        <div className="flex gap-6" style={{ alignItems: 'center', background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 9, padding: '0 10px' }}>
          <Search size={14} className="mut" />
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder={tab === 'receber' ? 'Cliente ou descrição...' : 'Descrição ou fornecedor...'}
            style={{ border: 'none', background: 'transparent', outline: 'none', minWidth: 160 }}
          />
        </div>
      </Field>
      <Field label="De"><input type="date" value={dataIni} onChange={(e) => setDataIni(e.target.value)} /></Field>
      <Field label="Até"><input type="date" value={dataFim} onChange={(e) => setDataFim(e.target.value)} /></Field>
      {(dataIni || dataFim) && (
        <Btn size="sm" icon={<CalendarRange size={14} />} onClick={() => { setDataIni(''); setDataFim('') }}>Limpar período</Btn>
      )}
      <Segmented value={fStatus} onChange={setFStatus} options={statusOptions} />
    </div>
  )

  return (
    <>
      <PageHead
        title={tab === 'receber' ? 'Contas a Receber' : 'Contas a Pagar'}
        subtitle={tab === 'receber' ? 'Lançamentos de clientes, filtros por período e status' : 'Despesas e fornecedores, filtros por período e status'}
      />

      {/* KPIs */}
      <div className="grid grid-4">
        <Stat tone="green" icon={<Wallet size={19} />} label="A receber em aberto" value={BRL(k.receberAberto)} />
        <Stat tone="red" icon={<Receipt size={19} />} label="A pagar em aberto" value={BRL(k.pagarAberto)} />
        <Stat tone={k.saldo >= 0 ? 'blue' : 'amber'} icon={<DollarSign size={19} />} label="Saldo previsto" value={BRL(k.saldo)} />
        <Stat tone="purple" icon={<TrendingUp size={19} />} label="Recebido no mês" value={BRL(k.recebidoMes)} />
      </div>

      {/* CONTAS A RECEBER */}
      {tab === 'receber' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1.7fr 1fr', gap: 12, marginTop: 16 }}>
        <Card>
          <CardHead title="Contas a Receber" sub={`${listReceber.length} lançamento(s)`} icon={<Wallet size={18} />}>
            {filtroPeriodo}
            <Btn variant="primary" size="sm" icon={<Plus size={15} />} onClick={() => { setFormR(emptyReceber()); setOpenR(true) }}>
              Adicionar
            </Btn>
          </CardHead>
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Cliente</th><th>Descrição</th><th>Categoria</th>
                  <th className="right">Valor</th><th>Vencimento</th><th>Status</th><th className="right">Ações</th>
                </tr>
              </thead>
              <tbody>
                {listReceber.map((c) => (
                  <tr key={c.id}>
                    <td className="bold">{clientName(c.clientId)}</td>
                    <td>{c.descricao}</td>
                    <td><Badge tone={CAT_TONE[c.categoria] || 'gray'}>{catLabel(c.categoria)}</Badge></td>
                    <td className="right mono bold">{BRL(c.valor)}</td>
                    <td className={isVencido(c) ? 'bold' : ''} style={isVencido(c) ? { color: 'var(--red)' } : undefined}>{fmtDate(c.vencimento)}</td>
                    <td><StatusFin item={c} /></td>
                    <td className="right nowrap">
                      {c.status !== 'pago' && (
                        <Btn variant="green" size="sm" icon={<Check size={14} />} onClick={() => marcarPago('contasReceber', c)}>Pago</Btn>
                      )}
                      <Btn variant="ghost" size="sm" icon={<Pencil size={14} />} onClick={() => editarReceber(c)} aria-label="Editar" />
                      <Btn variant="ghost" size="sm" icon={<Trash2 size={14} />} onClick={() => excluir('contasReceber', c, 'conta a receber')} aria-label="Excluir" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!listReceber.length && <EmptyState icon={<Wallet size={40} />} title="Nenhuma conta a receber" sub="Ajuste o filtro ou adicione um lançamento." />}
          </div>
        </Card>
        <Card>
          <CardHead title="Resumo por categoria" sub="Total classificado" icon={<Layers size={18} />} />
          <div style={{ padding: '6px 0' }}>
            {totaisReceberCat.map(([cat, total]) => (
              <div key={cat} className="between" style={{ padding: '11px 18px', borderBottom: '1px solid var(--border)' }}>
                <Badge tone={CAT_TONE[cat] || 'gray'}>{catLabel(cat)}</Badge>
                <span className="mono bold">{BRL(total)}</span>
              </div>
            ))}
            {!totaisReceberCat.length && <div className="mut" style={{ padding: '18px' }}>Sem lançamentos.</div>}
            <div className="between" style={{ padding: '14px 18px' }}>
              <span className="bold flex gap-6"><Calculator size={15} /> Total geral</span>
              <span className="mono bold" style={{ fontSize: 15 }}>{BRL(totalReceberGeral)}</span>
            </div>
          </div>
        </Card>
        </div>
      )}

      {/* CONTAS A PAGAR */}
      {tab === 'pagar' && (
        <Card style={{ marginTop: 16 }}>
          <CardHead title="Contas a Pagar" sub={`${listPagar.length} lançamento(s)`} icon={<Receipt size={18} />}>
            {filtroPeriodo}
            <Btn variant="primary" size="sm" icon={<Plus size={15} />} onClick={() => { setFormP(emptyPagar()); setOpenP(true) }}>
              Adicionar
            </Btn>
          </CardHead>
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Descrição</th><th>Fornecedor</th>
                  <th className="right">Valor</th><th>Vencimento</th><th>Status</th><th className="right">Ações</th>
                </tr>
              </thead>
              <tbody>
                {listPagar.map((c) => {
                  const forn = (db.fornecedores || []).find((f) => f.id === c.fornecedorId)
                  return (
                    <tr key={c.id}>
                      <td className="bold">{c.descricao}</td>
                      <td>{forn?.nomeFantasia || forn?.razaoSocial || '—'}</td>
                      <td className="right mono bold">{BRL(c.valor)}</td>
                      <td className={isVencido(c) ? 'bold' : ''} style={isVencido(c) ? { color: 'var(--red)' } : undefined}>{fmtDate(c.vencimento)}</td>
                      <td><StatusFin item={c} /></td>
                      <td className="right nowrap">
                        {c.status !== 'pago' && (
                          <Btn variant="green" size="sm" icon={<Check size={14} />} onClick={() => marcarPago('contasPagar', c)}>Pago</Btn>
                        )}
                        <Btn variant="ghost" size="sm" icon={<Pencil size={14} />} onClick={() => editarPagar(c)} aria-label="Editar" />
                        <Btn variant="ghost" size="sm" icon={<Trash2 size={14} />} onClick={() => excluirPagar(c)} aria-label="Excluir" />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {!listPagar.length && <EmptyState icon={<Receipt size={40} />} title="Nenhuma conta a pagar" sub="Ajuste o filtro ou adicione um lançamento." />}
          </div>
        </Card>
      )}


      {/* Modal: Adicionar/editar conta a receber */}
      <Modal open={openR} onClose={() => setOpenR(false)} title={formR.id ? 'Editar conta a receber' : 'Adicionar conta a receber'} icon={<Wallet size={20} color="var(--brand)" />}
        footer={<><Btn onClick={() => setOpenR(false)}>Cancelar</Btn><Btn variant="primary" onClick={salvarReceber}>{formR.id ? 'Salvar alterações' : 'Salvar'}</Btn></>}>
        <Field label="Cliente" required>
          <select value={formR.clientId} onChange={(e) => setR({ clientId: e.target.value })}>
            <option value="">Selecione o cliente</option>
            {(db.clients || []).slice().sort((a, b) => (a.nomeFantasia || a.razaoSocial || '').localeCompare(b.nomeFantasia || b.razaoSocial || '', 'pt-BR', { sensitivity: 'base' })).map((c) => <option key={c.id} value={c.id}>{c.nomeFantasia || c.razaoSocial}</option>)}
          </select>
        </Field>
        <Field label="Descrição" required>
          <input value={formR.descricao} onChange={(e) => setR({ descricao: e.target.value })} placeholder="Ex.: Mensalidade Junho/2026" />
        </Field>
        <div className="form-row-3">
          <Field label="Categoria">
            <select value={formR.categoria} onChange={(e) => setR({ categoria: e.target.value })}>
              {CAT_RECEBER.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </Field>
          <Field label="Valor (R$)" required>
            <input type="number" step="0.01" min="0" value={formR.valor} onChange={(e) => setR({ valor: e.target.value })} />
          </Field>
          <Field label="Vencimento">
            <input type="date" value={formR.vencimento} onChange={(e) => setR({ vencimento: e.target.value })} />
          </Field>
        </div>
        {!formR.id && (
          <Field label="Prazo (meses)" hint="Gera N parcelas mensais — use para mensalidades ou instalações parceladas">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input type="number" min="1" max="48" value={formR.prazoMeses} onChange={(e) => setR({ prazoMeses: e.target.value })} style={{ width: 80 }} />
              <CalendarClock size={15} className="mut" />
            </div>
          </Field>
        )}
      </Modal>

      {/* Modal: Adicionar/editar conta a pagar */}
      <Modal open={openP} onClose={() => setOpenP(false)} title={formP.id ? 'Editar conta a pagar' : 'Adicionar conta a pagar'} icon={<Receipt size={20} color="var(--brand)" />}
        footer={<><Btn onClick={() => setOpenP(false)}>Cancelar</Btn><Btn variant="primary" onClick={salvarPagar}>{formP.id ? 'Salvar alterações' : 'Salvar'}</Btn></>}>
        <Field label="Descrição" required>
          <input value={formP.descricao} onChange={(e) => setP({ descricao: e.target.value })} placeholder="Ex.: Aluguel do escritório" />
        </Field>
        <Field label="Fornecedor">
          <select value={formP.fornecedorId} onChange={(e) => setP({ fornecedorId: e.target.value })}>
            <option value="">Selecione o fornecedor</option>
            {(db.fornecedores || []).map((f) => <option key={f.id} value={f.id}>{f.nomeFantasia || f.razaoSocial}</option>)}
          </select>
        </Field>
        <div className="form-row-3">
          <Field label="Valor (R$)" required>
            <input type="number" step="0.01" min="0" value={formP.valor} onChange={(e) => setP({ valor: e.target.value })} />
          </Field>
          <Field label="Vencimento">
            <input type="date" value={formP.vencimento} onChange={(e) => setP({ vencimento: e.target.value })} />
          </Field>
        </div>
      </Modal>

    </>
  )
}
