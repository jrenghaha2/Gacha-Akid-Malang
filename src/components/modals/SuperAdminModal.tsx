import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Crown,
  Download,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  ShieldOff,
  Trash2,
  Unlock,
  Wrench,
  XCircle,
} from 'lucide-react';
import {
  DEFAULT_CONFIG,
  GachaConfig,
  GachaItem,
  GachaPlayer,
  HistoryEntry,
  PITY_TIERS,
  SuperAdminAccountSummary,
  Tier,
  TIER_EMOJI,
  TIER_HISTORY_CLS,
  TIER_LABEL,
  TIER_TEXT_400,
  TIERS,
  UserWorkspace,
  WhitelistEntry,
} from '../../types/gacha';
import { formatRp } from '../../utils/gachaEngine';
import { sfxPlay } from '../../utils/sfx';
import {
  addEmailToWhitelist,
  fetchAllAccountsForSuperAdmin,
  grantSuperAdminRole,
  removeEmailFromWhitelist,
  revokeSuperAdminRole,
  setAccountWhitelistStatus,
  setCloudItemStock,
  setGlobalWhitelistMode,
  subscribeWorkspace,
} from '../../services/firestoreSync';

type MainTab = 'accounts' | 'revenue' | 'whitelist';
type DetailTab = 'overview' | 'revenue' | 'items' | 'rates' | 'players' | 'history';
type RevenueSort = 'revenue' | 'pulls' | 'name';

interface SuperAdminModalProps {
  isOpen: boolean;
  currentUid: string;
  isPrimarySuperAdmin: boolean;
  onShowAlert: (title: string, message: string) => void;
  onShowConfirm: (opts: {
    title: string;
    message: string;
    confirmLabel?: string;
    danger?: boolean;
    onConfirm: () => void;
  }) => void;
  onClose: () => void;
}

function escapeCsvCell(val: string | number | boolean): string {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function downloadCsv(filename: string, rows: Array<Array<string | number | boolean>>): void {
  const csv = rows.map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const SuperAdminModal: React.FC<SuperAdminModalProps> = ({
  isOpen,
  currentUid,
  isPrimarySuperAdmin,
  onShowAlert,
  onShowConfirm,
  onClose,
}) => {
  const [mainTab, setMainTab] = useState<MainTab>('accounts');
  const [accounts, setAccounts] = useState<SuperAdminAccountSummary[]>([]);
  const [whitelistEntries, setWhitelistEntries] = useState<WhitelistEntry[]>([]);
  const [whitelistEnabled, setWhitelistEnabled] = useState<boolean>(false);
  const [loadingList, setLoadingList] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [revenueSort, setRevenueSort] = useState<RevenueSort>('revenue');

  // Busy flags
  const [roleBusyUid, setRoleBusyUid] = useState<string | null>(null);
  const [whitelistBusyKey, setWhitelistBusyKey] = useState<string | null>(null);
  const [globalToggleBusy, setGlobalToggleBusy] = useState(false);

  // Add whitelist email form
  const [newWlEmail, setNewWlEmail] = useState('');
  const [newWlNote, setNewWlNote] = useState('');
  const [addingWlEmail, setAddingWlEmail] = useState(false);

  // Selected account real-time inspector state
  const [selectedAccount, setSelectedAccount] = useState<SuperAdminAccountSummary | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>('overview');
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailWorkspace, setDetailWorkspace] = useState<UserWorkspace | null>(null);
  const [detailConfig, setDetailConfig] = useState<GachaConfig | null>(null);
  const [detailItems, setDetailItems] = useState<GachaItem[]>([]);
  const [detailPlayers, setDetailPlayers] = useState<GachaPlayer[]>([]);
  const [detailHistory, setDetailHistory] = useState<HistoryEntry[]>([]);

  // History sub-tab filters
  const [histSearch, setHistSearch] = useState('');
  const [histTier, setHistTier] = useState<'ALL' | Tier>('ALL');

  const loadAccounts = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await fetchAllAccountsForSuperAdmin(isPrimarySuperAdmin);
      setAccounts(res.accounts);
      setWhitelistEntries(res.whitelistEntries);
      setWhitelistEnabled(res.whitelistEnabled);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      onShowAlert('Gagal Memuat Daftar Akun', msg.slice(0, 240));
    } finally {
      setLoadingList(false);
    }
  }, [isPrimarySuperAdmin, onShowAlert]);

  useEffect(() => {
    if (!isOpen) {
      setSelectedAccount(null);
      return;
    }
    void loadAccounts();
  }, [isOpen, loadAccounts]);

  // Real-time subscription when inspecting a specific account
  useEffect(() => {
    if (!isOpen || !selectedAccount) {
      setDetailWorkspace(null);
      setDetailConfig(null);
      setDetailItems([]);
      setDetailPlayers([]);
      setDetailHistory([]);
      return;
    }

    setDetailLoading(true);
    setHistSearch('');
    setHistTier('ALL');

    const unsub = subscribeWorkspace(selectedAccount.uid, {
      onWorkspace: (ws) => {
        setDetailWorkspace(ws);
        setDetailLoading(false);
      },
      onConfig: (cfg) => setDetailConfig(cfg),
      onItems: (its) => setDetailItems(its),
      onPlayers: (pls) => setDetailPlayers(pls),
      onHistory: (hist) => setDetailHistory(hist),
      onError: (err) => {
        setDetailLoading(false);
        onShowAlert('Gagal Memuat Detail Akun', err.message.slice(0, 240));
      },
    });

    return () => unsub();
  }, [isOpen, selectedAccount, onShowAlert]);

  const globalTotals = useMemo(() => {
    return accounts.reduce(
      (acc, a) => ({
        revenue: acc.revenue + a.totalRevenue,
        pulls: acc.pulls + a.totalPulls,
        stock: acc.stock + a.totalStock,
        players: acc.players + a.playersCount,
        whitelistedCount: acc.whitelistedCount + (a.whitelisted ? 1 : 0),
        revenueActiveAccounts: acc.revenueActiveAccounts + (a.totalRevenue > 0 ? 1 : 0),
      }),
      { revenue: 0, pulls: 0, stock: 0, players: 0, whitelistedCount: 0, revenueActiveAccounts: 0 }
    );
  }, [accounts]);

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return accounts;
    return accounts.filter(
      (a) =>
        a.displayName.toLowerCase().includes(q) ||
        a.email.toLowerCase().includes(q) ||
        a.uid.toLowerCase().includes(q)
    );
  }, [accounts, searchQuery]);

  const sortedRevenueAccounts = useMemo(() => {
    const list = [...filteredAccounts];
    if (revenueSort === 'pulls') {
      list.sort((a, b) => b.totalPulls - a.totalPulls || b.totalRevenue - a.totalRevenue);
    } else if (revenueSort === 'name') {
      list.sort((a, b) => a.displayName.localeCompare(b.displayName));
    } else {
      list.sort((a, b) => b.totalRevenue - a.totalRevenue || b.totalPulls - a.totalPulls);
    }
    return list;
  }, [filteredAccounts, revenueSort]);

  // Pre-approved whitelist emails that haven't created a /users doc yet
  const pendingWhitelistEmails = useMemo(() => {
    const registeredEmails = new Set(accounts.map((a) => a.email.trim().toLowerCase()).filter(Boolean));
    return whitelistEntries.filter((entry) => !registeredEmails.has(entry.email.trim().toLowerCase()));
  }, [accounts, whitelistEntries]);

  const detailStats = useMemo(() => {
    const revenue = detailPlayers.reduce((s, p) => s + (p.totalSpending || 0), 0);
    const pulls = detailPlayers.reduce((s, p) => s + (p.totalPulls || 0), 0);
    const stock = detailItems.reduce((s, it) => s + Math.max(0, it.stock), 0);
    const tierCounts: Record<Tier, number> = {
      LEGENDARY: 0,
      EPIC: 0,
      SR: 0,
      RARE: 0,
      UNCOMMON: 0,
      COMMON: 0,
    };
    detailHistory.forEach((h) => {
      tierCounts[h.rarity] = (tierCounts[h.rarity] || 0) + 1;
    });
    return { revenue, pulls, stock, tierCounts };
  }, [detailPlayers, detailItems, detailHistory]);

  const filteredDetailHistory = useMemo(() => {
    const q = histSearch.trim().toLowerCase();
    return detailHistory.filter((h) => {
      if (histTier !== 'ALL' && h.rarity !== histTier) return false;
      if (q) {
        const hay = `${h.playerName} ${h.itemName} ${h.rarity} ${TIER_LABEL[h.rarity]}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [detailHistory, histSearch, histTier]);

  if (!isOpen) return null;

  const activeCfg = detailConfig || DEFAULT_CONFIG;

  const handleToggleGlobalWhitelist = () => {
    sfxPlay('click');
    const nextState = !whitelistEnabled;
    onShowConfirm({
      title: nextState ? 'Aktifkan Mode Maintenance?' : 'Matikan Mode Maintenance?',
      message: nextState
        ? 'Saat Mode Maintenance AKTIF:\n• Opsi "Mode Offline (Lokal)" akan disembunyikan (wajib login).\n• Pengguna yang sedang offline akan langsung diarahkan ke halaman login.\n• Akun di luar daftar izin maintenance akan melihat layar "Sistem Sedang Maintenance".'
        : 'Mode Maintenance akan dimatikan. Semua akun dan Mode Offline akan kembali bisa mengakses situs seperti biasa.',
      confirmLabel: nextState ? 'AKTIFKAN MAINTENANCE' : 'MATIKAN MAINTENANCE',
      danger: nextState,
      onConfirm: async () => {
        setGlobalToggleBusy(true);
        try {
          await setGlobalWhitelistMode(nextState);
          setWhitelistEnabled(nextState);
          await loadAccounts();
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          onShowAlert('Gagal Mengubah Mode Maintenance', msg.slice(0, 240));
        } finally {
          setGlobalToggleBusy(false);
        }
      },
    });
  };

  const handleToggleAccountWhitelist = async (acc: SuperAdminAccountSummary) => {
    if (acc.isPrimarySuperAdmin || acc.isExtraSuperAdmin) return;
    sfxPlay('click');
    const nextVal = !acc.whitelisted;
    setWhitelistBusyKey(acc.uid);
    try {
      await setAccountWhitelistStatus(acc.uid, acc.email, acc.displayName, nextVal);
      await loadAccounts();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      onShowAlert('Gagal Mengubah Akses Maintenance', msg.slice(0, 240));
    } finally {
      setWhitelistBusyKey(null);
    }
  };

  const handleAddWhitelistEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    sfxPlay('click');
    const cleanedEmail = newWlEmail.trim().toLowerCase();
    if (!cleanedEmail || !cleanedEmail.includes('@') || !cleanedEmail.includes('.')) {
      onShowAlert('Email Tidak Valid', 'Masukkan alamat email yang valid (contoh: panitia@gmail.com).');
      return;
    }
    setAddingWlEmail(true);
    try {
      const matched = accounts.find((a) => a.email.trim().toLowerCase() === cleanedEmail);
      await addEmailToWhitelist(cleanedEmail, newWlNote.trim() || matched?.displayName || '', matched?.uid);
      setNewWlEmail('');
      setNewWlNote('');
      await loadAccounts();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      onShowAlert('Gagal Menambah Akses Maintenance', msg.slice(0, 240));
    } finally {
      setAddingWlEmail(false);
    }
  };

  const handleDeleteWhitelistEntry = (entry: WhitelistEntry) => {
    sfxPlay('click');
    onShowConfirm({
      title: 'Cabut Akses Maintenance Email?',
      message: `Cabut izin bypass maintenance untuk "${entry.email}"? Saat Mode Maintenance aktif, akun ini akan melihat halaman maintenance.`,
      confirmLabel: 'CABUT AKSES',
      danger: true,
      onConfirm: async () => {
        setWhitelistBusyKey(entry.id);
        try {
          const matched = accounts.find((a) => a.email.trim().toLowerCase() === entry.email.trim().toLowerCase());
          await removeEmailFromWhitelist(entry.id, matched?.uid);
          await loadAccounts();
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          onShowAlert('Gagal Mencabut Akses Maintenance', msg.slice(0, 240));
        } finally {
          setWhitelistBusyKey(null);
        }
      },
    });
  };

  const handleToggleSuperAdmin = (acc: SuperAdminAccountSummary) => {
    if (!isPrimarySuperAdmin || acc.isPrimarySuperAdmin) return;
    sfxPlay('click');
    const willGrant = !acc.isExtraSuperAdmin;
    onShowConfirm({
      title: willGrant ? 'Angkat Jadi Superadmin?' : 'Cabut Akses Superadmin?',
      message: willGrant
        ? `Akun "${acc.displayName}" (${acc.email || acc.uid}) akan bisa melihat detail & revenue semua akun lain, mengatur Mode Maintenance, dan mengedit stok jarak jauh. Lanjutkan?`
        : `Cabut hak akses Superadmin dari "${acc.displayName}" (${acc.email || acc.uid})?`,
      confirmLabel: willGrant ? 'ANGKAT SUPERADMIN' : 'CABUT AKSES',
      danger: !willGrant,
      onConfirm: async () => {
        setRoleBusyUid(acc.uid);
        try {
          if (willGrant) {
            await grantSuperAdminRole(acc.uid, acc.email, acc.displayName);
          } else {
            await revokeSuperAdminRole(acc.uid);
          }
          await loadAccounts();
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          onShowAlert('Gagal Mengubah Role', msg.slice(0, 240));
        } finally {
          setRoleBusyUid(null);
        }
      },
    });
  };

  const handleRemoteStockChange = async (itemId: string, nextStock: number) => {
    if (!selectedAccount) return;
    try {
      await setCloudItemStock(selectedAccount.uid, itemId, Math.max(0, Math.min(1000000, Math.floor(nextStock))));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      onShowAlert('Gagal Update Stok Remote', msg.slice(0, 240));
    }
  };

  const handleExportAllCsv = () => {
    sfxPlay('click');
    const rows: Array<Array<string | number | boolean>> = [
      [
        'UID',
        'Nama',
        'Email',
        'Role',
        'Akses Maintenance',
        'Total Penghasilan (Rp)',
        'Kontribusi (%)',
        'Total Pull',
        'Rata-rata / Pull (Rp)',
        'Jumlah Player',
        'Jenis Item',
        'Total Sisa Stok',
        'Total Riwayat',
      ],
      ...accounts.map((a) => {
        const sharePct = globalTotals.revenue > 0 ? ((a.totalRevenue / globalTotals.revenue) * 100).toFixed(2) : '0.00';
        const avgPerPull = a.totalPulls > 0 ? Math.round(a.totalRevenue / a.totalPulls) : 0;
        return [
          a.uid,
          a.displayName,
          a.email || '-',
          a.isPrimarySuperAdmin ? 'Superadmin Utama' : a.isExtraSuperAdmin ? 'Superadmin' : 'Akun Biasa',
          a.whitelisted ? 'BYPASS MAINTENANCE' : 'MAINTENANCE',
          a.totalRevenue,
          `${sharePct}%`,
          a.totalPulls,
          avgPerPull,
          a.playersCount,
          a.itemsCount,
          a.totalStock,
          a.historyCount,
        ];
      }),
    ];
    downloadCsv(`superadmin-revenue-per-akun-${new Date().toISOString().slice(0, 10)}.csv`, rows);
  };

  const handleExportAccountCsv = () => {
    if (!selectedAccount) return;
    sfxPlay('click');
    const rows: Array<Array<string | number | boolean>> = [
      ['Tipe', 'Nama / Item', 'Tier / Info', 'Stok / Spending / Pull', 'Detail Tambahan'],
      ...detailItems.map((it) => ['ITEM', it.name, TIER_LABEL[it.tier], it.stock, 'Sisa Stok']),
      ...detailPlayers.map((p) => [
        'PLAYER',
        p.name,
        `${p.totalPulls} pull`,
        p.totalSpending,
        `Pity U:${p.uncPity} R:${p.rPity} SR:${p.srPity} E:${p.epicPity} L:${p.legPity}`,
      ]),
      ...detailHistory.map((h) => [
        'HISTORY',
        h.itemName,
        TIER_LABEL[h.rarity],
        h.playerName,
        `${h.isPity ? 'PITY' : 'NORMAL'} | ${h.timeMs ? new Date(h.timeMs).toLocaleString('id-ID') : '-'}`,
      ]),
    ];
    const safeSlug = (selectedAccount.displayName || selectedAccount.uid).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 30);
    downloadCsv(`superadmin-detail-${safeSlug}-${new Date().toISOString().slice(0, 10)}.csv`, rows);
  };

  const openAccountDetail = (acc: SuperAdminAccountSummary, initialTab: DetailTab = 'overview') => {
    sfxPlay('click');
    setSelectedAccount(acc);
    setDetailTab(initialTab);
  };

  return (
    <div
      className="fixed inset-0 z-[115] bg-black/85 backdrop-blur-md flex items-center justify-center p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-enter ak-cut bg-[#101319] border border-amber-400/60 w-full max-w-4xl max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl shadow-amber-500/10">
        <div className="h-1.5 w-full bg-gradient-to-r from-amber-500 via-yellow-300 to-orange-500 shrink-0" />

        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-amber-500/30 flex items-center justify-between gap-2 shrink-0 bg-[#141820]">
          <div className="min-w-0">
            <div className="font-mono-tech text-[10px] text-amber-400 tracking-[0.18em] flex items-center gap-1.5 flex-wrap">
              <Crown className="w-3.5 h-3.5 shrink-0" />
              <span>// ZEROTH OVERWATCH // {isPrimarySuperAdmin ? 'PRIMARY SUPERADMIN' : 'SUPERADMIN'}</span>
              {whitelistEnabled && (
                <span className="px-1.5 py-0.5 bg-amber-500/25 border border-amber-400/60 text-amber-300 text-[9px] font-bold">
                  🔧 MAINTENANCE AKTIF
                </span>
              )}
            </div>
            <h3 className="text-base sm:text-lg font-bold text-white tracking-wider uppercase truncate">
              {selectedAccount
                ? `INSPEKSI AKUN: ${detailWorkspace?.displayName || selectedAccount.displayName}`
                : '👑 SUPERADMIN COMMAND CENTER'}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => {
              sfxPlay('click');
              onClose();
            }}
            className="btn-press px-3 py-1 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 text-xs font-bold shrink-0"
          >
            ✕
          </button>
        </div>

        {/* Body */}
        {!selectedAccount ? (
          <div className="flex flex-col flex-1 overflow-hidden">
            {/* Top-Level Main Tabs */}
            <div className="px-4 py-2 bg-[#0d1015] border-b border-neutral-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'accounts', label: `👥 SEMUA AKUN (${accounts.length})` },
                    { id: 'revenue', label: '💵 REVENUE PER AKUN' },
                    {
                      id: 'whitelist',
                      label: whitelistEnabled
                        ? `🔧 MAINTENANCE AKTIF (${globalTotals.whitelistedCount + pendingWhitelistEmails.length})`
                        : `🔧 MAINTENANCE (${globalTotals.whitelistedCount + pendingWhitelistEmails.length})`,
                    },
                  ] as Array<{ id: MainTab; label: string }>
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      sfxPlay('click');
                      setMainTab(t.id);
                    }}
                    className={`btn-press px-3 py-1.5 text-[11px] font-bold tracking-wider rounded-sm ${
                      mainTab === t.id ? 'tab-active' : 'tab-inactive hover:text-neutral-200'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                disabled={loadingList}
                onClick={() => {
                  sfxPlay('click');
                  void loadAccounts();
                }}
                className="btn-press px-2.5 py-1.5 bg-neutral-800 hover:bg-neutral-700 border border-neutral-600 text-neutral-200 text-[11px] font-bold flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
                <span>REFRESH</span>
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto scroll-area flex-1 space-y-4">
              {/* TAB 1: SEMUA AKUN */}
              {mainTab === 'accounts' && (
                <>
                  {/* Global KPI Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="admin-row border-l-amber-400 text-center">
                      <div className="font-mono-tech text-[10px] text-neutral-400">TOTAL AKUN</div>
                      <div className="font-mono-tech text-lg font-bold text-white">{accounts.length}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        sfxPlay('click');
                        setMainTab('revenue');
                      }}
                      className="admin-row border-l-emerald-400 text-center hover:bg-emerald-500/10 transition cursor-pointer"
                      title="Lihat rincian revenue per akun"
                    >
                      <div className="font-mono-tech text-[10px] text-emerald-400">OMZET GABUNGAN ↗</div>
                      <div className="font-mono-tech text-sm sm:text-base font-bold text-emerald-300 truncate">
                        {formatRp(globalTotals.revenue)}
                      </div>
                    </button>
                    <div className="admin-row border-l-cyan-400 text-center">
                      <div className="font-mono-tech text-[10px] text-neutral-400">TOTAL PULL</div>
                      <div className="font-mono-tech text-lg font-bold text-cyan-300">{globalTotals.pulls}×</div>
                    </div>
                    <div className="admin-row border-l-orange-400 text-center">
                      <div className="font-mono-tech text-[10px] text-neutral-400">TOTAL SISA STOK</div>
                      <div className="font-mono-tech text-lg font-bold text-orange-300">{globalTotals.stock}</div>
                    </div>
                  </div>

                  {/* Maintenance quick status banner */}
                  <div
                    className={`px-3.5 py-2.5 rounded-sm border flex flex-wrap items-center justify-between gap-2 text-xs ${
                      whitelistEnabled
                        ? 'bg-amber-500/15 border-amber-400/50 text-amber-100'
                        : 'bg-neutral-900/80 border-neutral-800 text-neutral-300'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      {whitelistEnabled ? (
                        <Wrench className="w-4 h-4 text-amber-400 shrink-0" />
                      ) : (
                        <Unlock className="w-4 h-4 text-neutral-400 shrink-0" />
                      )}
                      <span>
                        {whitelistEnabled ? (
                          <>
                            <strong className="text-amber-300">Mode Maintenance AKTIF:</strong> Mode Offline dimatikan, akun tanpa akses bypass akan melihat halaman maintenance.
                          </>
                        ) : (
                          <>
                            Mode Maintenance sedang <strong className="text-neutral-200">NONAKTIF</strong> (situs terbuka untuk semua & Mode Offline aktif).
                          </>
                        )}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        sfxPlay('click');
                        setMainTab('whitelist');
                      }}
                      className="btn-press px-2.5 py-1 bg-amber-400/15 hover:bg-amber-400/30 border border-amber-400/50 text-amber-300 text-[10px] font-bold shrink-0"
                    >
                      ATUR MAINTENANCE →
                    </button>
                  </div>

                  {/* Search & Export Toolbar */}
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative flex-1 min-w-[200px]">
                      <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Cari nama akun, email, atau UID..."
                        className="admin-input !pl-8"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={accounts.length === 0}
                      onClick={handleExportAllCsv}
                      className="btn-press px-3 py-2 bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-500/50 text-emerald-300 text-xs font-bold flex items-center gap-1.5 disabled:opacity-40"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>CSV SEMUA</span>
                    </button>
                  </div>

                  {/* Account Cards */}
                  {loadingList && accounts.length === 0 ? (
                    <div className="text-center py-12 font-mono-tech text-xs text-amber-400 animate-pulse">
                      MEMUAT DATA SELURUH AKUN CLOUD...
                    </div>
                  ) : filteredAccounts.length === 0 ? (
                    <div className="text-center py-10 text-xs text-neutral-500">
                      Tidak ada akun yang cocok dengan pencarian.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {filteredAccounts.map((acc) => {
                        const isSelf = acc.uid === currentUid;
                        const isAnySuperAdmin = acc.isPrimarySuperAdmin || acc.isExtraSuperAdmin;
                        const revShare =
                          globalTotals.revenue > 0 ? Math.round((acc.totalRevenue / globalTotals.revenue) * 100) : 0;
                        return (
                          <div
                            key={acc.uid}
                            className={`p-3.5 rounded-sm border transition ${
                              acc.isPrimarySuperAdmin
                                ? 'bg-amber-500/10 border-amber-400/50'
                                : acc.isExtraSuperAdmin
                                  ? 'bg-cyan-500/10 border-cyan-400/40'
                                  : 'bg-[#161a22] border-neutral-800 hover:border-orange-500/45'
                            }`}
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2 mb-2">
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-sm font-bold text-white truncate">{acc.displayName}</span>
                                  {acc.isPrimarySuperAdmin && (
                                    <span className="font-mono-tech text-[9px] px-1.5 py-0.5 bg-amber-400 text-neutral-950 font-bold">
                                      👑 SUPERADMIN UTAMA
                                    </span>
                                  )}
                                  {!acc.isPrimarySuperAdmin && acc.isExtraSuperAdmin && (
                                    <span className="font-mono-tech text-[9px] px-1.5 py-0.5 bg-cyan-400 text-neutral-950 font-bold">
                                      🛡️ SUPERADMIN
                                    </span>
                                  )}
                                  {isSelf && (
                                    <span className="font-mono-tech text-[9px] px-1.5 py-0.5 bg-orange-500/25 border border-orange-500/50 text-orange-300 font-bold">
                                      AKUN ANDA
                                    </span>
                                  )}
                                  {!isAnySuperAdmin && (
                                    <span
                                      className={`font-mono-tech text-[9px] px-1.5 py-0.5 border font-bold ${
                                        acc.whitelisted
                                          ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                                          : 'bg-neutral-800 border-neutral-700 text-neutral-400'
                                      }`}
                                    >
                                      {acc.whitelisted ? '✓ BYPASS MAINTENANCE' : 'MAINTENANCE'}
                                    </span>
                                  )}
                                </div>
                                <div className="font-mono-tech text-[11px] text-neutral-400 truncate mt-0.5">
                                  {acc.email || '(Email belum tercatat — akan muncul setelah login berikutnya)'}
                                </div>
                                <div className="font-mono-tech text-[10px] text-neutral-500 truncate">UID: {acc.uid}</div>
                              </div>

                              <div className="text-right shrink-0">
                                <div className="font-mono-tech text-sm sm:text-base font-bold text-emerald-300">
                                  {formatRp(acc.totalRevenue)}
                                </div>
                                <div className="font-mono-tech text-[10px] text-neutral-400">
                                  {revShare}% omzet · {acc.totalPulls}× pull · {acc.playersCount} player
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-neutral-800/80">
                              <div className="font-mono-tech text-[11px] text-neutral-400 flex flex-wrap gap-x-3 gap-y-0.5">
                                <span>
                                  Item: <strong className="text-white">{acc.itemsCount}</strong>
                                </span>
                                <span>
                                  Stok: <strong className="text-cyan-300">{acc.totalStock}</strong>
                                </span>
                                <span>
                                  History: <strong className="text-neutral-200">{acc.historyCount}</strong>
                                </span>
                                {acc.config && (
                                  <span>
                                    1× Pull: <strong className="text-amber-300">{formatRp(acc.config.singlePrice)}</strong>
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5">
                                {!isAnySuperAdmin && (
                                  <button
                                    type="button"
                                    disabled={whitelistBusyKey === acc.uid}
                                    onClick={() => void handleToggleAccountWhitelist(acc)}
                                    className={`btn-press px-2.5 py-1.5 text-[10px] font-bold border flex items-center gap-1 disabled:opacity-50 ${
                                      acc.whitelisted
                                        ? 'bg-emerald-500/20 hover:bg-red-600/25 border-emerald-400/50 hover:border-red-400/50 text-emerald-300 hover:text-red-300'
                                        : 'bg-neutral-800 hover:bg-emerald-500/25 border-neutral-600 hover:border-emerald-400/50 text-neutral-300 hover:text-emerald-300'
                                    }`}
                                    title={acc.whitelisted ? 'Cabut izin bypass maintenance' : 'Izinkan masuk saat maintenance'}
                                  >
                                    {acc.whitelisted ? (
                                      <>
                                        <ShieldCheck className="w-3 h-3" />
                                        <span>CABUT AKSES</span>
                                      </>
                                    ) : (
                                      <>
                                        <Wrench className="w-3 h-3" />
                                        <span>IZINKAN SAAT MT</span>
                                      </>
                                    )}
                                  </button>
                                )}

                                {isPrimarySuperAdmin && !acc.isPrimarySuperAdmin && (
                                  <button
                                    type="button"
                                    disabled={roleBusyUid === acc.uid}
                                    onClick={() => handleToggleSuperAdmin(acc)}
                                    className={`btn-press px-2.5 py-1.5 text-[10px] font-bold border flex items-center gap-1 ${
                                      acc.isExtraSuperAdmin
                                        ? 'bg-red-600/20 hover:bg-red-600/35 border-red-500/50 text-red-300'
                                        : 'bg-cyan-500/15 hover:bg-cyan-500/30 border-cyan-400/50 text-cyan-300'
                                    }`}
                                  >
                                    {acc.isExtraSuperAdmin ? (
                                      <>
                                        <ShieldOff className="w-3 h-3" />
                                        <span>CABUT ROLE</span>
                                      </>
                                    ) : (
                                      <>
                                        <Shield className="w-3 h-3" />
                                        <span>JADIKAN SUPERADMIN</span>
                                      </>
                                    )}
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => openAccountDetail(acc, 'revenue')}
                                  className="btn-press px-2.5 py-1.5 bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/50 text-emerald-300 text-[10px] font-bold"
                                >
                                  💵 REVENUE
                                </button>

                                <button
                                  type="button"
                                  onClick={() => openAccountDetail(acc, 'overview')}
                                  className="btn-press px-3 py-1.5 bg-amber-400 hover:bg-amber-300 text-neutral-950 text-[11px] font-bold tracking-wider"
                                >
                                  🔍 DETAIL →
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}

              {/* TAB 2: REVENUE PER AKUN */}
              {mainTab === 'revenue' && (
                <div className="space-y-4">
                  {/* Grand Total Hero */}
                  <div className="p-5 bg-gradient-to-br from-emerald-500/25 via-amber-500/15 to-[#14171c] border border-emerald-400/50 rounded-sm">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="font-mono-tech text-[10px] text-emerald-300 tracking-widest uppercase">
                          TOTAL OMZET GABUNGAN SEMUA AKUN
                        </div>
                        <div className="font-mono-tech text-2xl sm:text-3xl font-bold text-white mt-1">
                          {formatRp(globalTotals.revenue)}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={accounts.length === 0}
                        onClick={handleExportAllCsv}
                        className="btn-press px-3 py-2 bg-emerald-500/25 hover:bg-emerald-500/40 border border-emerald-400/60 text-emerald-200 text-xs font-bold flex items-center gap-1.5 disabled:opacity-40"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>EXPORT CSV REVENUE</span>
                      </button>
                    </div>
                    <div className="font-mono-tech text-xs text-neutral-300 mt-3 flex flex-wrap gap-x-5 gap-y-1">
                      <span>
                        Akun Beromzet: <strong className="text-white">{globalTotals.revenueActiveAccounts}/{accounts.length}</strong>
                      </span>
                      <span>
                        Total Pull: <strong className="text-cyan-300">{globalTotals.pulls}×</strong>
                      </span>
                      <span>
                        Total Player: <strong className="text-orange-300">{globalTotals.players}</strong>
                      </span>
                      <span>
                        Rata-rata/Pull:{' '}
                        <strong className="text-amber-300">
                          {formatRp(globalTotals.pulls > 0 ? Math.round(globalTotals.revenue / globalTotals.pulls) : 0)}
                        </strong>
                      </span>
                    </div>
                  </div>

                  {/* Filter & Sort Controls */}
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative flex-1 min-w-[200px]">
                      <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Filter akun..."
                        className="admin-input !pl-8"
                      />
                    </div>
                    <select
                      value={revenueSort}
                      onChange={(e) => setRevenueSort(e.target.value as RevenueSort)}
                      className="admin-input !w-auto text-xs font-mono-tech"
                    >
                      <option value="revenue">Urut: Omzet Tertinggi</option>
                      <option value="pulls">Urut: Pull Terbanyak</option>
                      <option value="name">Urut: Nama Akun (A-Z)</option>
                    </select>
                  </div>

                  {/* Per-Account Revenue Breakdown */}
                  {loadingList && accounts.length === 0 ? (
                    <div className="text-center py-10 font-mono-tech text-xs text-amber-400 animate-pulse">
                      MENGHITUNG REVENUE PER AKUN...
                    </div>
                  ) : sortedRevenueAccounts.length === 0 ? (
                    <div className="text-center py-10 text-xs text-neutral-500">Belum ada data akun.</div>
                  ) : (
                    <div className="space-y-2.5">
                      {sortedRevenueAccounts.map((acc, index) => {
                        const sharePct =
                          globalTotals.revenue > 0 ? (acc.totalRevenue / globalTotals.revenue) * 100 : 0;
                        const shareRounded = sharePct.toFixed(1);
                        const avgPull = acc.totalPulls > 0 ? Math.round(acc.totalRevenue / acc.totalPulls) : 0;
                        const avgPlayer = acc.playersCount > 0 ? Math.round(acc.totalRevenue / acc.playersCount) : 0;

                        return (
                          <div
                            key={acc.uid}
                            className="p-3.5 rounded-sm bg-[#161a22] border border-neutral-800 hover:border-emerald-400/50 transition space-y-2.5"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                <div
                                  className={`w-7 h-7 rounded-sm font-mono-tech text-xs font-bold flex items-center justify-center shrink-0 ${
                                    index === 0
                                      ? 'bg-amber-400 text-neutral-950'
                                      : index === 1
                                        ? 'bg-neutral-300 text-neutral-950'
                                        : index === 2
                                          ? 'bg-orange-500 text-neutral-950'
                                          : 'bg-neutral-800 text-neutral-400 border border-neutral-700'
                                  }`}
                                >
                                  #{index + 1}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-sm font-bold text-white truncate">{acc.displayName}</span>
                                    {acc.isPrimarySuperAdmin && (
                                      <span className="font-mono-tech text-[9px] px-1.5 py-0.5 bg-amber-400 text-neutral-950 font-bold">
                                        UTAMA
                                      </span>
                                    )}
                                    {acc.uid === currentUid && (
                                      <span className="font-mono-tech text-[9px] px-1.5 py-0.5 bg-orange-500/20 border border-orange-500/40 text-orange-300 font-bold">
                                        ANDA
                                      </span>
                                    )}
                                  </div>
                                  <div className="font-mono-tech text-[11px] text-neutral-400 truncate">
                                    {acc.email || acc.uid}
                                  </div>
                                </div>
                              </div>

                              <div className="text-right shrink-0">
                                <div className="font-mono-tech text-base sm:text-lg font-bold text-emerald-300">
                                  {formatRp(acc.totalRevenue)}
                                </div>
                                <div className="font-mono-tech text-[10px] text-amber-300">
                                  {shareRounded}% dari total omzet
                                </div>
                              </div>
                            </div>

                            {/* Proportional Share Bar */}
                            <div className="h-2 bg-neutral-900 border border-neutral-800 overflow-hidden">
                              <div
                                className="h-full bg-gradient-to-r from-emerald-500 via-amber-400 to-orange-500 transition-all duration-300"
                                style={{ width: `${Math.min(100, Math.max(acc.totalRevenue > 0 ? 2 : 0, sharePct))}%` }}
                              />
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              <div className="font-mono-tech text-[11px] text-neutral-400 flex flex-wrap gap-x-3.5 gap-y-0.5">
                                <span>
                                  Pull: <strong className="text-cyan-300">{acc.totalPulls}×</strong>
                                </span>
                                <span>
                                  Player: <strong className="text-white">{acc.playersCount}</strong>
                                </span>
                                <span>
                                  Avg/Pull: <strong className="text-amber-300">{formatRp(avgPull)}</strong>
                                </span>
                                <span>
                                  Avg/Player: <strong className="text-neutral-200">{formatRp(avgPlayer)}</strong>
                                </span>
                                {acc.config && (
                                  <span>
                                    Harga 1×: <strong className="text-orange-300">{formatRp(acc.config.singlePrice)}</strong>
                                  </span>
                                )}
                              </div>

                              <button
                                type="button"
                                onClick={() => openAccountDetail(acc, 'revenue')}
                                className="btn-press px-3 py-1 bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/50 text-emerald-300 text-[10px] font-bold tracking-wider"
                              >
                                💵 RINCIAN PER PLAYER →
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: MAINTENANCE MODE ACCESS CONTROL */}
              {mainTab === 'whitelist' && (
                <div className="space-y-4">
                  {/* Global Maintenance Mode Master Switch */}
                  <div
                    className={`p-4 rounded-sm border space-y-3 ${
                      whitelistEnabled
                        ? 'bg-amber-500/15 border-amber-400/60'
                        : 'bg-[#161a22] border-amber-500/35'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="font-mono-tech text-[10px] tracking-widest uppercase text-amber-400">
                          // ZEROTH SYSTEM CONTROL // MAINTENANCE POLICY
                        </div>
                        <div className="text-base font-bold text-white flex items-center gap-2">
                          {whitelistEnabled ? (
                            <>
                              <Wrench className="w-4 h-4 text-amber-400" />
                              <span>MODE MAINTENANCE GLOBAL: AKTIF</span>
                            </>
                          ) : (
                            <>
                              <Unlock className="w-4 h-4 text-emerald-400" />
                              <span>MODE MAINTENANCE GLOBAL: NONAKTIF</span>
                            </>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={globalToggleBusy}
                        onClick={handleToggleGlobalWhitelist}
                        className={`btn-press px-4 py-2.5 text-xs font-bold tracking-wider border flex items-center gap-2 disabled:opacity-50 ${
                          whitelistEnabled
                            ? 'bg-emerald-500/20 hover:bg-emerald-500/35 border-emerald-400/60 text-emerald-200'
                            : 'bg-amber-500 hover:bg-amber-400 border-amber-300 text-neutral-950'
                        }`}
                      >
                        {whitelistEnabled ? (
                          <>
                            <Unlock className="w-4 h-4" />
                            <span>{globalToggleBusy ? 'MENYIMPAN...' : 'MATIKAN MODE MAINTENANCE'}</span>
                          </>
                        ) : (
                          <>
                            <Wrench className="w-4 h-4" />
                            <span>{globalToggleBusy ? 'MENYIMPAN...' : 'AKTIFKAN MODE MAINTENANCE'}</span>
                          </>
                        )}
                      </button>
                    </div>

                    <div className="text-xs text-neutral-300 leading-relaxed bg-[#0c0f14]/80 border border-neutral-800 p-3 space-y-1">
                      <div>
                        • Saat <strong className="text-amber-300">AKTIF</strong>: tombol{' '}
                        <strong className="text-white">Mode Offline (Lokal)</strong> otomatis hilang dan pengguna wajib login.
                      </div>
                      <div>
                        • Pengguna yang sedang berada di Mode Offline akan langsung diarahkan ke layar login secara real-time.
                      </div>
                      <div>
                        • Akun di luar daftar akses bypass akan melihat layar <strong className="text-amber-300">"Sistem Sedang Maintenance"</strong>, sementara <strong className="text-emerald-300">Superadmin</strong> & akun berizin tetap bisa masuk normal.
                      </div>
                    </div>
                  </div>

                  {/* Pre-Approve New Email Form */}
                  <form onSubmit={handleAddWhitelistEmail} className="admin-row space-y-2.5">
                    <div className="text-xs font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                      <Plus className="w-3.5 h-3.5" />
                      <span>Tambah Email Akses Bypass Maintenance (Bisa Sebelum Login Pertama Kali)</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="email"
                        required
                        value={newWlEmail}
                        onChange={(e) => setNewWlEmail(e.target.value)}
                        placeholder="panitia.booth@gmail.com"
                        maxLength={120}
                        className="admin-input text-xs sm:col-span-1"
                      />
                      <input
                        type="text"
                        value={newWlNote}
                        onChange={(e) => setNewWlNote(e.target.value)}
                        placeholder="Catatan / Nama Booth (opsional)"
                        maxLength={100}
                        className="admin-input text-xs sm:col-span-1"
                      />
                      <button
                        type="submit"
                        disabled={addingWlEmail}
                        className="btn-press py-2 px-3 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-neutral-950 text-xs font-bold tracking-wider flex items-center justify-center gap-1.5"
                      >
                        <ShieldCheck className="w-4 h-4" />
                        <span>{addingWlEmail ? 'MENYIMPAN...' : '+ IZINKAN EMAIL'}</span>
                      </button>
                    </div>
                  </form>

                  {/* Registered Accounts Maintenance Bypass Matrix */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-bold text-cyan-400 uppercase tracking-wider">
                        🔧 Akses Bypass Maintenance Per Akun Terdaftar ({accounts.length})
                      </div>
                      <div className="relative w-full sm:w-64">
                        <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Cari akun..."
                          className="admin-input !pl-8 !py-1.5 text-xs"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      {filteredAccounts.map((acc) => {
                        const isAnySuperAdmin = acc.isPrimarySuperAdmin || acc.isExtraSuperAdmin;
                        return (
                          <div
                            key={acc.uid}
                            className="admin-row flex flex-wrap items-center justify-between gap-2"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs font-bold text-white truncate">{acc.displayName}</span>
                                {isAnySuperAdmin ? (
                                  <span className="font-mono-tech text-[9px] px-1.5 py-0.5 bg-amber-400/20 border border-amber-400/50 text-amber-300 font-bold">
                                    👑 AUTO-LOLOS (SUPERADMIN)
                                  </span>
                                ) : acc.whitelisted ? (
                                  <span className="font-mono-tech text-[9px] px-1.5 py-0.5 bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 font-bold">
                                    ✓ BYPASS MAINTENANCE
                                  </span>
                                ) : (
                                  <span className="font-mono-tech text-[9px] px-1.5 py-0.5 bg-amber-500/15 border border-amber-500/40 text-amber-300 font-bold">
                                    🔧 LIHAT LAYAR MAINTENANCE
                                  </span>
                                )}
                              </div>
                              <div className="font-mono-tech text-[10px] text-neutral-400 truncate">
                                {acc.email || `UID: ${acc.uid}`}
                              </div>
                            </div>

                            {!isAnySuperAdmin && (
                              <button
                                type="button"
                                disabled={whitelistBusyKey === acc.uid}
                                onClick={() => void handleToggleAccountWhitelist(acc)}
                                className={`btn-press px-3 py-1.5 text-[11px] font-bold border flex items-center gap-1.5 shrink-0 disabled:opacity-50 ${
                                  acc.whitelisted
                                    ? 'bg-red-600/20 hover:bg-red-600/35 border-red-500/50 text-red-300'
                                    : 'bg-emerald-500/20 hover:bg-emerald-500/35 border-emerald-400/50 text-emerald-300'
                                }`}
                              >
                                {acc.whitelisted ? (
                                  <>
                                    <XCircle className="w-3.5 h-3.5" />
                                    <span>CABUT AKSES</span>
                                  </>
                                ) : (
                                  <>
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    <span>IZINKAN MASUK</span>
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Pre-Approved Emails (Not yet signed in) */}
                  {pendingWhitelistEmails.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-neutral-800">
                      <div className="text-xs font-bold text-amber-300 uppercase tracking-wider">
                        ⏳ Email Akses Maintenance (Belum Pernah Login) ({pendingWhitelistEmails.length})
                      </div>
                      <div className="space-y-1.5">
                        {pendingWhitelistEmails.map((entry) => (
                          <div key={entry.id} className="admin-row flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-mono-tech text-xs font-bold text-emerald-300 truncate">
                                {entry.email}
                              </div>
                              {entry.note && <div className="text-[11px] text-neutral-400 truncate">{entry.note}</div>}
                            </div>
                            <button
                              type="button"
                              disabled={whitelistBusyKey === entry.id}
                              onClick={() => handleDeleteWhitelistEntry(entry)}
                              className="btn-press px-2.5 py-1.5 bg-red-600/20 hover:bg-red-600/35 border border-red-500/50 text-red-300 text-[10px] font-bold flex items-center gap-1 shrink-0 disabled:opacity-50"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>HAPUS</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : (
          /* Real-time Inspector View */
          <div className="flex flex-col flex-1 overflow-hidden">
            {/* Sub-header */}
            <div className="px-4 py-2.5 bg-[#0d1015] border-b border-neutral-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    sfxPlay('click');
                    setSelectedAccount(null);
                    void loadAccounts();
                  }}
                  className="btn-press px-2.5 py-1.5 bg-neutral-800 hover:bg-neutral-700 border border-neutral-600 text-neutral-200 text-xs font-bold flex items-center gap-1 shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>KEMBALI</span>
                </button>
                <div className="min-w-0">
                  <div className="font-mono-tech text-[11px] text-emerald-400 truncate">
                    ● LIVE REAL-TIME · {detailWorkspace?.email || selectedAccount.email || selectedAccount.uid}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={handleExportAccountCsv}
                className="btn-press px-3 py-1.5 bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-500/50 text-emerald-300 text-[11px] font-bold flex items-center gap-1.5 shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>EXPORT CSV AKUN</span>
              </button>
            </div>

            {/* 6 Detail Tabs */}
            <div className="px-4 py-2 bg-[#11151d] border-b border-neutral-800 flex flex-wrap gap-1.5 shrink-0">
              {(
                [
                  { id: 'overview', label: '💰 RINGKASAN' },
                  { id: 'revenue', label: '💵 REVENUE' },
                  { id: 'items', label: `🎁 ITEM & STOK (${detailItems.length})` },
                  { id: 'rates', label: '🎯 RATE & PITY' },
                  { id: 'players', label: `👥 PLAYERS (${detailPlayers.length})` },
                  { id: 'history', label: `📜 RIWAYAT (${detailHistory.length})` },
                ] as Array<{ id: DetailTab; label: string }>
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    sfxPlay('click');
                    setDetailTab(t.id);
                  }}
                  className={`btn-press px-2.5 py-1.5 text-[11px] font-bold tracking-wider rounded-sm ${
                    detailTab === t.id ? 'tab-active' : 'tab-inactive hover:text-neutral-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* Detail Tab Content */}
            <div className="p-4 sm:p-5 overflow-y-auto scroll-area flex-1 space-y-4">
              {detailLoading ? (
                <div className="text-center py-12 font-mono-tech text-xs text-amber-400 animate-pulse">
                  MENGHUBUNGKAN STREAM REAL-TIME AKUN...
                </div>
              ) : (
                <>
                  {/* 1. OVERVIEW */}
                  {detailTab === 'overview' && (
                    <div className="space-y-4">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            sfxPlay('click');
                            setDetailTab('revenue');
                          }}
                          className="admin-row text-center hover:bg-emerald-500/10 transition cursor-pointer"
                        >
                          <div className="font-mono-tech text-[10px] text-emerald-400">REVENUE AKUN ↗</div>
                          <div className="font-mono-tech text-sm sm:text-base font-bold text-amber-300 truncate">
                            {formatRp(detailStats.revenue)}
                          </div>
                        </button>
                        <div className="admin-row text-center">
                          <div className="font-mono-tech text-[10px] text-neutral-400">TOTAL PULL</div>
                          <div className="font-mono-tech text-lg font-bold text-white">{detailStats.pulls}×</div>
                        </div>
                        <div className="admin-row text-center">
                          <div className="font-mono-tech text-[10px] text-neutral-400">SISA STOK</div>
                          <div className="font-mono-tech text-lg font-bold text-cyan-300">{detailStats.stock}</div>
                        </div>
                        <div className="admin-row text-center">
                          <div className="font-mono-tech text-[10px] text-neutral-400">PLAYERS</div>
                          <div className="font-mono-tech text-lg font-bold text-orange-300">{detailPlayers.length}</div>
                        </div>
                      </div>

                      {/* Pricing & Bundles */}
                      <div className="admin-row space-y-2">
                        <div className="text-xs font-bold text-amber-400 uppercase tracking-wider">
                          🏷️ Pengaturan Harga & Bundling
                        </div>
                        <div className="font-mono-tech text-xs text-neutral-200">
                          Harga 1× Pull: <strong className="text-amber-300">{formatRp(activeCfg.singlePrice)}</strong>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {activeCfg.bundles.length === 0 ? (
                            <span className="text-xs text-neutral-500">Tidak ada paket bundling.</span>
                          ) : (
                            activeCfg.bundles.map((b, idx) => (
                              <span
                                key={`${b.qty}-${idx}`}
                                className="font-mono-tech text-[11px] px-2.5 py-1 bg-cyan-500/15 border border-cyan-400/40 text-cyan-300"
                              >
                                {b.qty}× = {formatRp(b.price)}
                              </span>
                            ))
                          )}
                        </div>
                      </div>

                      {/* Realita Drop vs Setting */}
                      <div className="space-y-1.5">
                        <div className="text-xs font-bold text-orange-400 uppercase tracking-wider">
                          📊 Distribusi Perolehan Tier (Real vs Setting)
                        </div>
                        {TIERS.map((tier) => {
                          const cnt = detailStats.tierCounts[tier] || 0;
                          const realPct =
                            detailHistory.length > 0 ? ((cnt / detailHistory.length) * 100).toFixed(2) : '0.00';
                          const setPct = (activeCfg.rates[tier] * 100).toFixed(2);
                          return (
                            <div
                              key={tier}
                              className="admin-row flex items-center justify-between text-xs font-mono-tech"
                            >
                              <span className={`font-bold ${TIER_TEXT_400[tier]}`}>
                                {TIER_EMOJI[tier]} {TIER_LABEL[tier]}
                              </span>
                              <span className="text-neutral-300">
                                {cnt}× · Real <strong className="text-white">{realPct}%</strong> / Set {setPct}%
                              </span>
                            </div>
                          );
                        })}
                      </div>

                      {/* Visual Config Info */}
                      <div className="admin-row space-y-1 text-xs font-mono-tech text-neutral-400">
                        <div className="text-cyan-400 font-bold uppercase mb-1">🖼️ Pengaturan Visual & QR Cloud</div>
                        <div>
                          BG Blur: {activeCfg.bgBlur}px · Dim: {activeCfg.bgDim}%
                        </div>
                        <div className="truncate">BG URL: {activeCfg.bgUrl || '(Default)'}</div>
                        <div className="truncate">QR URL: {activeCfg.qrUrl || '(Default Bawaan)'}</div>
                      </div>
                    </div>
                  )}

                  {/* 2. DEDICATED PER-ACCOUNT REVENUE TAB */}
                  {detailTab === 'revenue' && (
                    <div className="space-y-4">
                      <div className="p-5 bg-gradient-to-br from-orange-500/25 via-amber-500/15 to-[#14171c] border border-orange-500/50 rounded-sm">
                        <div className="font-mono-tech text-[10px] text-orange-300 tracking-widest uppercase">
                          TOTAL REVENUE AKUN — {detailWorkspace?.displayName || selectedAccount.displayName}
                        </div>
                        <div className="font-mono-tech text-3xl font-bold text-white mt-1">
                          {formatRp(detailStats.revenue)}
                        </div>
                        <div className="font-mono-tech text-xs text-neutral-300 mt-2.5 flex flex-wrap gap-x-5 gap-y-1">
                          <span>
                            Total Pull: <strong className="text-cyan-300">{detailStats.pulls}×</strong>
                          </span>
                          <span>
                            Player: <strong className="text-white">{detailPlayers.length}</strong>
                          </span>
                          <span>
                            Rata-rata/Pull:{' '}
                            <strong className="text-amber-300">
                              {formatRp(detailStats.pulls > 0 ? Math.round(detailStats.revenue / detailStats.pulls) : 0)}
                            </strong>
                          </span>
                          <span>
                            Harga 1×: <strong className="text-orange-300">{formatRp(activeCfg.singlePrice)}</strong>
                          </span>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <div className="text-xs font-bold text-amber-400 uppercase tracking-wider">
                          💵 Rincian Pendapatan Per Player ({detailPlayers.length})
                        </div>
                        {detailPlayers.length === 0 ? (
                          <div className="text-center py-8 text-xs text-neutral-500">
                            Belum ada transaksi / player pada akun ini.
                          </div>
                        ) : (
                          [...detailPlayers]
                            .sort((a, b) => b.totalSpending - a.totalSpending || b.totalPulls - a.totalPulls)
                            .map((p) => {
                              const share =
                                detailStats.revenue > 0 ? Math.round((p.totalSpending / detailStats.revenue) * 100) : 0;
                              return (
                                <div key={p.id} className="admin-row space-y-1.5">
                                  <div className="flex items-center justify-between gap-2 text-xs">
                                    <span className="font-bold text-white truncate">
                                      {p.name}{' '}
                                      <span className="font-mono-tech text-[10px] text-neutral-400 font-normal">
                                        ({p.totalPulls}× pull)
                                      </span>
                                    </span>
                                    <span className="font-mono-tech text-amber-300 font-bold shrink-0">
                                      {formatRp(p.totalSpending)} ({share}%)
                                    </span>
                                  </div>
                                  <div className="h-1.5 bg-neutral-800 overflow-hidden">
                                    <div className="h-full bg-orange-500" style={{ width: `${share}%` }} />
                                  </div>
                                </div>
                              );
                            })
                        )}
                      </div>
                    </div>
                  )}

                  {/* 3. ITEMS & REMOTE STOCK */}
                  {detailTab === 'items' && (
                    <div className="space-y-4">
                      <div className="text-xs text-neutral-400 bg-[#0d1015] border border-neutral-800 p-2.5">
                        Sebagai Superadmin, Anda dapat memantau dan{' '}
                        <strong className="text-amber-300">mengubah stok item secara langsung (real-time)</strong> untuk
                        membantu panitia booth.
                      </div>
                      {TIERS.map((tier) => {
                        const tierItems = detailItems.filter((it) => it.tier === tier);
                        if (tierItems.length === 0) return null;
                        return (
                          <div key={tier} className="space-y-1.5">
                            <div className={`text-xs font-bold uppercase tracking-wider ${TIER_TEXT_400[tier]}`}>
                              {TIER_EMOJI[tier]} {TIER_LABEL[tier]} ({tierItems.length})
                            </div>
                            {tierItems.map((it) => (
                              <div key={it.id} className="admin-row flex flex-wrap items-center justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <div className="text-xs font-bold text-white truncate">{it.name}</div>
                                  <span
                                    className={`stock-badge font-mono-tech mt-0.5 ${
                                      it.stock <= 0
                                        ? 'bg-red-500/20 text-red-300 border border-red-500/40'
                                        : it.stock <= 3
                                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                                          : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                    }`}
                                  >
                                    {it.stock <= 0 ? 'HABIS' : `STOK: ${it.stock}`}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      sfxPlay('click');
                                      void handleRemoteStockChange(it.id, Math.max(0, it.stock - 1));
                                    }}
                                    className="btn-press w-7 h-7 bg-neutral-800 hover:bg-neutral-700 text-white text-xs font-bold"
                                  >
                                    -
                                  </button>
                                  <input
                                    type="number"
                                    min={0}
                                    value={it.stock}
                                    onChange={(e) =>
                                      void handleRemoteStockChange(
                                        it.id,
                                        Math.max(0, Math.floor(Number(e.target.value) || 0))
                                      )
                                    }
                                    className="admin-input !w-16 text-center !py-1 font-mono-tech text-xs"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      sfxPlay('click');
                                      void handleRemoteStockChange(it.id, it.stock + 1);
                                    }}
                                    className="btn-press w-7 h-7 bg-neutral-800 hover:bg-neutral-700 text-white text-xs font-bold"
                                  >
                                    +
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* 4. RATES & PITY */}
                  {detailTab === 'rates' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <div className="text-xs font-bold text-orange-400 uppercase tracking-wider">
                          🎲 Drop Rates Aktif
                        </div>
                        {TIERS.map((tier) => (
                          <div key={tier} className="admin-row flex items-center justify-between text-xs font-mono-tech">
                            <span className={`font-bold ${TIER_TEXT_400[tier]}`}>
                              {TIER_EMOJI[tier]} {TIER_LABEL[tier]}
                            </span>
                            <span className="text-white font-bold">{(activeCfg.rates[tier] * 100).toFixed(3)}%</span>
                          </div>
                        ))}
                      </div>

                      <div className="space-y-2">
                        <div className="text-xs font-bold text-cyan-400 uppercase tracking-wider">
                          🎯 Pengaturan Pity Aktif
                        </div>
                        {PITY_TIERS.map((tier) => {
                          const val = activeCfg.pity[tier] || 0;
                          return (
                            <div key={tier} className="admin-row flex items-center justify-between text-xs font-mono-tech">
                              <span className={`font-bold ${TIER_TEXT_400[tier]}`}>
                                {TIER_EMOJI[tier]} {TIER_LABEL[tier]}
                              </span>
                              <span className={val > 0 ? 'text-emerald-300 font-bold' : 'text-neutral-500'}>
                                {val > 0 ? `Garansi Pull ke-${val}` : 'OFF'}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* 5. PLAYERS */}
                  {detailTab === 'players' && (
                    <div className="space-y-2">
                      {detailPlayers.length === 0 ? (
                        <div className="text-center py-8 text-xs text-neutral-500">Belum ada player terdaftar.</div>
                      ) : (
                        [...detailPlayers]
                          .sort((a, b) => b.totalSpending - a.totalSpending || b.totalPulls - a.totalPulls)
                          .map((p) => (
                            <div key={p.id} className="admin-row space-y-1.5 text-xs">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-white truncate">
                                  {p.name}{' '}
                                  {detailWorkspace?.activePlayerId === p.id && (
                                    <span className="font-mono-tech text-[9px] px-1.5 py-0.5 bg-orange-500 text-neutral-950 ml-1">
                                      AKTIF
                                    </span>
                                  )}
                                </span>
                                <span className="font-mono-tech text-amber-300 font-bold shrink-0">
                                  {formatRp(p.totalSpending)} · {p.totalPulls}×
                                </span>
                              </div>
                              <div className="font-mono-tech text-[11px] text-neutral-400 flex flex-wrap gap-x-3">
                                <span>
                                  Pity U:<strong className="text-green-400">{p.uncPity}</strong> R:
                                  <strong className="text-sky-400">{p.rPity}</strong> S:
                                  <strong className="text-purple-400">{p.srPity}</strong> E:
                                  <strong className="text-yellow-400">{p.epicPity}</strong> L:
                                  <strong className="text-orange-400">{p.legPity}</strong>
                                </span>
                              </div>
                              <div className="font-mono-tech text-[10px] text-neutral-500 flex flex-wrap justify-between gap-1">
                                <span>
                                  Drop L:{p.tierCounts.LEGENDARY} E:{p.tierCounts.EPIC} SR:{p.tierCounts.SR} R:
                                  {p.tierCounts.RARE} U:{p.tierCounts.UNCOMMON} C:{p.tierCounts.COMMON}
                                </span>
                                <span>
                                  Terakhir: {p.lastPullAt ? new Date(p.lastPullAt).toLocaleString('id-ID') : '-'}
                                </span>
                              </div>
                            </div>
                          ))
                      )}
                    </div>
                  )}

                  {/* 6. HISTORY */}
                  {detailTab === 'history' && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={histSearch}
                          onChange={(e) => setHistSearch(e.target.value)}
                          placeholder="🔍 Cari player atau item..."
                          className="admin-input sm:col-span-2"
                        />
                        <select
                          value={histTier}
                          onChange={(e) => setHistTier(e.target.value as 'ALL' | Tier)}
                          className="admin-input text-xs"
                        >
                          <option value="ALL">Semua Tier</option>
                          {TIERS.map((t) => (
                            <option key={t} value={t}>
                              {TIER_LABEL[t]}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        {filteredDetailHistory.length === 0 ? (
                          <div className="text-center py-8 text-xs text-neutral-500">
                            Tidak ada riwayat pull.
                          </div>
                        ) : (
                          filteredDetailHistory.slice(0, 300).map((entry) => (
                            <div
                              key={entry.id}
                              className={`px-3 py-2 rounded-sm flex items-center justify-between gap-2 text-xs ${TIER_HISTORY_CLS[entry.rarity]}`}
                            >
                              <div className="min-w-0 flex items-center gap-2">
                                <span>{TIER_EMOJI[entry.rarity]}</span>
                                <div className="min-w-0">
                                  <div className="font-bold truncate">
                                    {entry.itemName}{' '}
                                    {entry.isPity && (
                                      <span className="font-mono-tech text-[9px] px-1 py-0.5 bg-yellow-400/20 text-yellow-300 border border-yellow-400/40 ml-1">
                                        PITY
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[10px] opacity-80 truncate">
                                    {entry.playerName} · {TIER_LABEL[entry.rarity]}
                                  </div>
                                </div>
                              </div>
                              <div className="font-mono-tech text-[10px] opacity-75 shrink-0">
                                {entry.timeMs
                                  ? new Date(entry.timeMs).toLocaleString('id-ID', {
                                      day: '2-digit',
                                      month: 'short',
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })
                                  : '-'}
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
