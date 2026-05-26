import React, { useEffect, useMemo, useState } from "react";
import { initializeApp } from "firebase/app";
import { doc, getFirestore, onSnapshot, serverTimestamp, setDoc } from "firebase/firestore";
import { motion } from "framer-motion";
import {
  Home,
  Users,
  Plus,
  ReceiptText,
  WalletCards,
  Trash2,
  CheckCircle2,
  UserPlus,
  HandCoins,
  ArrowRight,
  Pencil,
  Save,
} from "lucide-react";

const LOCAL_FALLBACK_KEY = "nihao_payback_app_local_fallback_v1";
const VIEWER_STORAGE_KEY = "nihao_payback_viewer_v1";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

const hasFirebaseConfig = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId);
const firebaseApp = hasFirebaseConfig ? initializeApp(firebaseConfig) : null;
const db = firebaseApp ? getFirestore(firebaseApp) : null;
const groupDocRef = db ? doc(db, "groups", "main") : null;

const defaultMembers = [
  { id: "m1", name: "胡", color: "from-blue-500 to-cyan-500", joinedAt: "2026-05-26", active: true },
  { id: "m2", name: "郭", color: "from-emerald-500 to-teal-500", joinedAt: "2026-05-26", active: true },
  { id: "m3", name: "詹", color: "from-pink-500 to-rose-500", joinedAt: "2026-05-26", active: true },
];

const defaultExpenses = [
  {
    id: "e1",
    title: "火鍋",
    amount: 1500,
    payerId: "m1",
    participantIds: ["m1", "m2", "m3"],
    splitType: "average",
    category: "餐飲",
    date: "2026-05-26",
    note: "三人平均分攤",
    paid: false,
  },
  {
    id: "e2",
    title: "計程車",
    amount: 360,
    payerId: "m2",
    participantIds: ["m1", "m2", "m3"],
    splitType: "average",
    category: "交通",
    date: "2026-05-26",
    note: "回住宿處",
    paid: false,
  },
];

const currency = (value) => {
  const safe = Number.isFinite(Number(value)) ? Number(value) : 0;
  return new Intl.NumberFormat("zh-TW", {
    style: "currency",
    currency: "TWD",
    maximumFractionDigits: 0,
  }).format(safe);
};

const today = () => new Date().toISOString().slice(0, 10);

function Avatar({ member, size = "md" }) {
  const sizeClass = size === "sm" ? "h-8 w-8 text-xs" : "h-11 w-11 text-sm";
  return (
    <div
      className={`${sizeClass} flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br ${
        member?.color || "from-slate-400 to-slate-600"
      } font-bold text-white shadow-sm`}
      title={member?.name}
    >
      {member?.name?.slice(0, 1) || "?"}
    </div>
  );
}

function Card({ children, className = "", onClick }) {
  return (
    <div onClick={onClick} className={`rounded-2xl border border-slate-200 bg-white p-4 shadow-sm ${className}`}>
      {children}
    </div>
  );
}

function Button({ children, onClick, type = "button", variant = "primary", className = "", disabled = false }) {
  const variants = {
    primary: "bg-slate-950 text-white hover:bg-slate-800",
    secondary: "bg-slate-100 text-slate-900 hover:bg-slate-200",
    outline: "border border-slate-300 bg-white text-slate-900 hover:bg-slate-50",
    danger: "bg-rose-50 text-rose-600 hover:bg-rose-100",
    ghost: "text-slate-600 hover:bg-slate-100",
    money: "bg-gradient-to-r from-blue-700 to-cyan-600 text-white shadow-lg shadow-blue-100 hover:from-blue-800 hover:to-cyan-700",
  };
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${className}`}
    >
      {children}
    </button>
  );
}

function calculateShares(expense) {
  const ids = expense.participantIds || [];
  if (!ids.length) return {};

  if (expense.customShares) {
    return ids.reduce((acc, memberId) => {
      acc[memberId] = Math.round(Number(expense.customShares[memberId]) || 0);
      return acc;
    }, {});
  }

  const amount = Number(expense.amount) || 0;
  const base = Math.floor(amount / ids.length);
  const remainder = amount - base * ids.length;

  return ids.reduce((acc, memberId, index) => {
    acc[memberId] = base + (index === 0 ? remainder : 0);
    return acc;
  }, {});
}

function calculateBalances(members, expenses) {
  const balances = members.reduce((acc, member) => {
    acc[member.id] = { paid: 0, owed: 0, net: 0 };
    return acc;
  }, {});

  expenses.forEach((expense) => {
    const amount = Number(expense.amount) || 0;
    if (!balances[expense.payerId]) return;
    balances[expense.payerId].paid += amount;

    const shares = calculateShares(expense);
    Object.entries(shares).forEach(([memberId, share]) => {
      if (!balances[memberId]) return;
      balances[memberId].owed += share;
    });
  });

  Object.keys(balances).forEach((memberId) => {
    balances[memberId].net = balances[memberId].paid - balances[memberId].owed;
  });

  return balances;
}

function calculateSettlements(members, balances) {
  const debtors = members
    .map((m) => ({ ...m, amount: Math.round(-(balances[m.id]?.net || 0)) }))
    .filter((m) => m.amount > 0)
    .sort((a, b) => b.amount - a.amount);

  const creditors = members
    .map((m) => ({ ...m, amount: Math.round(balances[m.id]?.net || 0) }))
    .filter((m) => m.amount > 0)
    .sort((a, b) => b.amount - a.amount);

  const result = [];
  let i = 0;
  let j = 0;

  while (i < debtors.length && j < creditors.length) {
    const amount = Math.min(debtors[i].amount, creditors[j].amount);
    if (amount > 0) {
      result.push({
        id: `${debtors[i].id}-${creditors[j].id}-${amount}-${result.length}`,
        from: debtors[i],
        to: creditors[j],
        amount,
        done: false,
      });
    }
    debtors[i].amount -= amount;
    creditors[j].amount -= amount;
    if (debtors[i].amount === 0) i += 1;
    if (creditors[j].amount === 0) j += 1;
  }

  return result;
}

function getViewerSummary(viewerId, settlements) {
  const toPay = settlements.filter((item) => item.from.id === viewerId);
  const toReceive = settlements.filter((item) => item.to.id === viewerId);
  const payAmount = toPay.reduce((sum, item) => sum + item.amount, 0);
  const receiveAmount = toReceive.reduce((sum, item) => sum + item.amount, 0);
  return { toPay, toReceive, payAmount, receiveAmount };
}

function loadState() {
  try {
    const raw = localStorage.getItem(LOCAL_FALLBACK_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function loadViewerId() {
  try {
    return localStorage.getItem(VIEWER_STORAGE_KEY) || defaultMembers[0].id;
  } catch {
    return defaultMembers[0].id;
  }
}

async function saveCloudState(nextMembers, nextExpenses) {
  if (!groupDocRef) {
    localStorage.setItem(LOCAL_FALLBACK_KEY, JSON.stringify({ members: nextMembers, expenses: nextExpenses }));
    return;
  }

  await setDoc(
    groupDocRef,
    {
      members: nextMembers,
      expenses: nextExpenses,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}


function ViewerSwitcher({ members, viewerId, setViewerId }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
      <label className="text-xs font-bold text-slate-500">目前檢視者</label>
      <select
        value={viewerId}
        onChange={(e) => setViewerId(e.target.value)}
        className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold outline-none focus:border-blue-400"
      >
        {members.map((member) => (
          <option key={member.id} value={member.id}>
            {member.name} 看到的金額
          </option>
        ))}
      </select>
    </div>
  );
}

function AppShell({ children, activeTab, setActiveTab, members, viewerId, setViewerId, syncStatus }) {
  const tabs = [
    { id: "home", label: "首頁", icon: Home },
    { id: "group", label: "群組", icon: Users },
    { id: "add", label: "記帳", icon: ReceiptText },
    { id: "settle", label: "結算", icon: WalletCards },
  ];

  const statusText = {
    synced: "Firebase 已同步",
    connecting: "Firebase 連線中",
    local: "尚未設定 Firebase，目前使用本機資料",
    error: "Firebase 同步失敗，請檢查 Firestore Rules 或環境變數",
  }[syncStatus] || "Firebase 狀態確認中";

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top,_#e0f2fe,_#f8fafc_38%,_#ffffff)] text-slate-950">
      <div className="mx-auto flex min-h-screen w-full max-w-md flex-col px-4 pb-24 pt-5">
        <header className="mb-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 via-cyan-500 to-emerald-400 shadow-lg shadow-cyan-200">
              <HandCoins className="h-6 w-6 text-white" />
            </div>
            <div>
              <h1 className="text-2xl font-black tracking-tight">泥好，還錢</h1>
            </div>
          </div>
          <Button variant="money" className="rounded-2xl px-4 py-3" onClick={() => setActiveTab("add")}> 
            <Plus className="h-5 w-5" />
            新增支出
          </Button>
        </header>

        <div className="mb-4 space-y-2">
          <ViewerSwitcher members={members} viewerId={viewerId} setViewerId={setViewerId} />
          <div className="rounded-xl bg-white/70 px-3 py-2 text-xs font-bold text-slate-600 shadow-sm">
            {statusText}
          </div>
        </div>

        <main className="flex-1">{children}</main>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-10 mx-auto max-w-md border-t border-slate-200 bg-white/90 px-3 py-2 shadow-[0_-10px_30px_rgba(15,23,42,0.08)] backdrop-blur">
        <div className="grid grid-cols-4 gap-1">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex flex-col items-center justify-center rounded-2xl px-2 py-2 text-xs font-semibold transition ${
                  active ? "bg-blue-50 text-blue-700" : "text-slate-500 hover:bg-slate-50"
                }`}
              >
                <Icon className="mb-1 h-5 w-5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

function HomePage({ members, expenses, balances, settlements, viewerId, setActiveTab, deleteExpense }) {
  const viewer = members.find((m) => m.id === viewerId) || members[0];
  const summary = getViewerSummary(viewer.id, settlements);
  const totalExpense = expenses.reduce((sum, item) => sum + Number(item.amount || 0), 0);

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
      <Card className="overflow-hidden border-0 bg-gradient-to-br from-blue-700 via-cyan-600 to-emerald-500 text-white shadow-lg shadow-cyan-100">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm text-white/80">{viewer.name} 目前要處理</p>
            <p className="mt-1 text-4xl font-black">{currency(summary.payAmount)}</p>
            <p className="mt-1 text-sm text-white/80">需要付給別人的金額</p>
          </div>
          <Avatar member={viewer} />
        </div>
        <div className="mt-5 grid grid-cols-2 gap-3">
          <div className="rounded-2xl bg-white/15 p-3">
            <p className="text-xs text-white/70">我要付</p>
            <p className="mt-1 text-lg font-bold">{currency(summary.payAmount)}</p>
          </div>
          <div className="rounded-2xl bg-white/15 p-3">
            <p className="text-xs text-white/70">別人欠我</p>
            <p className="mt-1 text-lg font-bold">{currency(summary.receiveAmount)}</p>
          </div>
        </div>
      </Card>

      <Button variant="money" className="w-full rounded-3xl py-4 text-base" onClick={() => setActiveTab("add")}> 
        <Plus className="h-6 w-6" />
        新增一筆金額
      </Button>

      <section>
        <h2 className="mb-3 text-lg font-black">{viewer.name} 的付款清單</h2>
        {summary.toPay.length === 0 && summary.toReceive.length === 0 ? (
          <Card className="bg-emerald-50 text-center text-emerald-700">
            <CheckCircle2 className="mx-auto mb-2 h-8 w-8" />
            <p className="font-black">目前沒有欠款</p>
            <p className="mt-1 text-sm">這位成員沒有需要付給別人的金額。</p>
          </Card>
        ) : (
          <div className="space-y-3">
            {summary.toPay.map((item) => (
              <Card key={item.id} className="p-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <Avatar member={item.to} size="sm" />
                    <div>
                      <p className="font-bold">付給 {item.to.name}</p>
                      <p className="text-xs text-slate-500">{viewer.name} 欠對方</p>
                    </div>
                  </div>
                  <p className="text-lg font-black text-rose-600">{currency(item.amount)}</p>
                </div>
              </Card>
            ))}
            {summary.toReceive.map((item) => (
              <Card key={item.id} className="p-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <Avatar member={item.from} size="sm" />
                    <div>
                      <p className="font-bold">{item.from.name} 要付我</p>
                      <p className="text-xs text-slate-500">對方欠 {viewer.name}</p>
                    </div>
                  </div>
                  <p className="text-lg font-black text-emerald-600">{currency(item.amount)}</p>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-black">群組摘要</h2>
          <button onClick={() => setActiveTab("group")} className="text-sm font-semibold text-blue-700">
            管理
          </button>
        </div>
        <Card className="cursor-pointer transition hover:-translate-y-0.5 hover:shadow-md" onClick={() => setActiveTab("group")}> 
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-2xl">🧾</div>
              <div>
                <h3 className="font-black">三人分帳群組</h3>
                <p className="mt-1 text-sm text-slate-500">{members.length} 人・總支出 {currency(totalExpense)}</p>
                <div className="mt-2 flex -space-x-2">
                  {members.slice(0, 5).map((m) => (
                    <Avatar key={m.id} member={m} size="sm" />
                  ))}
                </div>
              </div>
            </div>
            <ArrowRight className="h-5 w-5 text-slate-400" />
          </div>
        </Card>
      </section>

      <section>
        <h2 className="mb-3 text-lg font-black">記帳紀錄</h2>
        <div className="space-y-3">
          {expenses.length === 0 ? (
            <Card className="text-center text-slate-500">目前還沒有記帳紀錄。</Card>
          ) : (
            expenses.map((expense) => {
              const payer = members.find((m) => m.id === expense.payerId);
              return (
                <Card key={expense.id} className="p-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-blue-50 text-blue-700">
                        <ReceiptText className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate font-bold">{expense.title}</p>
                        <p className="text-xs text-slate-500">{payer?.name} 先付・{expense.date}</p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <p className="font-black">{currency(expense.amount)}</p>
                      <Button
                        variant="danger"
                        className="h-12 w-12 rounded-2xl p-0"
                        onClick={(event) => {
                          event.stopPropagation();
                          deleteExpense(expense.id);
                        }}
                      >
                        <Trash2 className="h-6 w-6" />
                      </Button>
                    </div>
                  </div>
                </Card>
              );
            })
          )}
        </div>
      </section>
    </motion.div>
  );
}

function EditableMemberRow({ member, index, renameMember, deleteMember }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(member.name);

  useEffect(() => setName(member.name), [member.name]);

  const save = () => {
    const cleanName = name.trim();
    if (!cleanName) return;
    renameMember(member.id, cleanName);
    setEditing(false);
  };

  return (
    <div className="rounded-2xl bg-slate-50 p-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <Avatar member={member} />
          <div className="min-w-0 flex-1">
            {editing ? (
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-blue-300 bg-white px-3 py-2 text-sm font-bold outline-none"
                autoFocus
              />
            ) : (
              <p className="truncate font-bold">{member.name}</p>
            )}
            <p className="mt-1 text-xs text-slate-500">{index < 3 ? "" : "後續新增・"}加入日 {member.joinedAt}</p>
          </div>
        </div>
        {editing ? (
          <Button variant="secondary" className="h-9 w-9 p-0" onClick={save}>
            <Save className="h-4 w-4" />
          </Button>
        ) : (
          <Button variant="ghost" className="h-9 w-9 p-0" onClick={() => setEditing(true)}>
            <Pencil className="h-4 w-4" />
          </Button>
        )}
        {index >= 3 && (
          <Button variant="ghost" className="h-9 w-9 p-0" onClick={() => deleteMember(member.id)}>
            <Trash2 className="h-4 w-4" />
          </Button>
        )}
      </div>
    </div>
  );
}

function GroupPage({ members, expenses, balances, addMember, renameMember, deleteMember, setActiveTab }) {
  const [name, setName] = useState("");
  const totalExpense = expenses.reduce((sum, item) => sum + Number(item.amount || 0), 0);

  const handleAdd = () => {
    const cleanName = name.trim();
    if (!cleanName) return;
    addMember(cleanName);
    setName("");
  };

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
      <Button variant="money" className="w-full rounded-3xl py-4 text-base" onClick={() => setActiveTab("add")}> 
        <Plus className="h-6 w-6" />
        新增一筆金額
      </Button>

      <Card>
        <p className="text-sm font-semibold text-blue-700">群組</p>
        <h2 className="mt-1 text-2xl font-black">三人分帳群組</h2>
        <p className="mt-2 text-sm leading-6 text-slate-500">目前有 3 位起始成員；若後續有人加入，可再新增成員。新增成員不會自動改動舊支出。</p>
        <div className="mt-4 grid grid-cols-3 gap-2">
          <div className="rounded-2xl bg-slate-50 p-3">
            <p className="text-xs text-slate-500">成員</p>
            <p className="mt-1 text-xl font-black">{members.length}</p>
          </div>
          <div className="rounded-2xl bg-slate-50 p-3">
            <p className="text-xs text-slate-500">支出</p>
            <p className="mt-1 text-xl font-black">{expenses.length}</p>
          </div>
          <div className="rounded-2xl bg-slate-50 p-3">
            <p className="text-xs text-slate-500">總額</p>
            <p className="mt-1 text-xl font-black">{currency(totalExpense)}</p>
          </div>
        </div>
      </Card>

      <Card>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-black">成員管理</h3>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-500">次要功能</span>
        </div>
        <div className="space-y-3">
          {members.map((member, index) => (
            <EditableMemberRow key={member.id} member={member} index={index} renameMember={renameMember} deleteMember={deleteMember} />
          ))}
        </div>
        <div className="mt-4 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-3">
          <p className="mb-2 text-sm font-bold text-slate-600">新增成員</p>
          <div className="flex gap-2">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="輸入新成員名稱"
              className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-400"
            />
            <Button variant="secondary" onClick={handleAdd}>
              <UserPlus className="h-4 w-4" />
              新增
            </Button>
          </div>
        </div>
      </Card>

      <Card>
        <h3 className="mb-3 font-black">成員結餘</h3>
        <div className="space-y-2">
          {members.map((member) => {
            const net = balances[member.id]?.net || 0;
            return (
              <div key={member.id} className="flex items-center justify-between rounded-xl bg-white py-2">
                <div className="flex items-center gap-3">
                  <Avatar member={member} size="sm" />
                  <span className="font-semibold">{member.name}</span>
                </div>
                <span className={`font-black ${net >= 0 ? "text-emerald-600" : "text-rose-600"}`}>{currency(net)}</span>
              </div>
            );
          })}
        </div>
      </Card>
    </motion.div>
  );
}

function AddExpensePage({ members, addExpense }) {
  const [title, setTitle] = useState("晚餐");
  const [amount, setAmount] = useState("900");
  const [payerId, setPayerId] = useState(members[0]?.id || "");
  const [participantIds, setParticipantIds] = useState(members.map((m) => m.id));
  const [category, setCategory] = useState("餐飲");
  const [date, setDate] = useState(today());
  const [note, setNote] = useState("");
  const [shareAmounts, setShareAmounts] = useState({});
  const [isCustomSplit, setIsCustomSplit] = useState(false);
  const [success, setSuccess] = useState(false);

  const averageShares = useMemo(() => {
    const amountNumber = Number(amount) || 0;
    if (!participantIds.length) return {};
    const base = Math.floor(amountNumber / participantIds.length);
    const remainder = amountNumber - base * participantIds.length;
    return participantIds.reduce((acc, id, index) => {
      acc[id] = base + (index === 0 ? remainder : 0);
      return acc;
    }, {});
  }, [amount, participantIds]);

  useEffect(() => {
    setParticipantIds((prev) => {
      const valid = prev.filter((id) => members.some((m) => m.id === id));
      return valid.length ? valid : members.map((m) => m.id);
    });
    if (!members.some((m) => m.id === payerId)) setPayerId(members[0]?.id || "");
  }, [members, payerId]);

  useEffect(() => {
    if (!isCustomSplit) {
      setShareAmounts(averageShares);
      return;
    }

    setShareAmounts((prev) => {
      const next = {};
      participantIds.forEach((id) => {
        next[id] = prev[id] ?? averageShares[id] ?? 0;
      });
      return next;
    });
  }, [averageShares, isCustomSplit, participantIds]);

  const shareTotal = useMemo(() => {
    return participantIds.reduce((sum, id) => sum + (Number(shareAmounts[id]) || 0), 0);
  }, [participantIds, shareAmounts]);

  const amountNumber = Number(amount) || 0;
  const shareDifference = amountNumber - shareTotal;
  const canSubmit = title.trim() && amountNumber > 0 && payerId && participantIds.length > 0 && shareDifference === 0;

  const toggleParticipant = (id) => {
    setParticipantIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const updateShare = (memberId, value) => {
    setIsCustomSplit(true);
    setShareAmounts((prev) => ({ ...prev, [memberId]: value === "" ? "" : Math.max(0, Math.round(Number(value) || 0)) }));
  };

  const resetToAverage = () => {
    setIsCustomSplit(false);
    setShareAmounts(averageShares);
  };

  const submit = (e) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!canSubmit) return;

    const customShares = participantIds.reduce((acc, id) => {
      acc[id] = Math.round(Number(shareAmounts[id]) || 0);
      return acc;
    }, {});

    addExpense({
      title: cleanTitle,
      amount: Math.round(amountNumber),
      payerId,
      participantIds,
      customShares,
      splitType: isCustomSplit ? "custom" : "average",
      category,
      date,
      note,
      paid: false,
    });

    setTitle("晚餐");
    setAmount("");
    setNote("");
    setIsCustomSplit(false);
    setSuccess(true);
    window.setTimeout(() => setSuccess(false), 1800);
  };

  return (
    <motion.form initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} onSubmit={submit} className="space-y-4">
      <Card className="border-2 border-blue-200 bg-blue-50/60">
        <p className="text-sm font-semibold text-blue-700">主要功能</p>
        <h2 className="mt-1 text-2xl font-black">新增一筆金額</h2>
        <p className="mt-2 text-sm text-slate-600">先輸入金額，再選付款者與參與者。分帳預設平均，也可以直接改每個人的金額。</p>
      </Card>

      <Card className="space-y-4 border-2 border-blue-100">
        <label className="block">
          <span className="text-sm font-bold">金額</span>
          <div className="mt-2 flex items-center rounded-2xl border-2 border-blue-400 bg-white px-4 py-3 shadow-sm">
            <span className="mr-2 text-xl font-black text-slate-400">$</span>
            <input
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                if (!isCustomSplit) setShareAmounts({});
              }}
              inputMode="numeric"
              placeholder="輸入金額"
              className="w-full bg-transparent text-3xl font-black outline-none"
            />
          </div>
        </label>

        <label className="block">
          <span className="text-sm font-bold">支出名稱</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="例如：火鍋、計程車、房租" className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-3 outline-none focus:border-blue-400" />
        </label>

        <label className="block">
          <span className="text-sm font-bold">付款者</span>
          <select value={payerId} onChange={(e) => setPayerId(e.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-3 outline-none focus:border-blue-400">
            {members.map((member) => (
              <option key={member.id} value={member.id}>{member.name}</option>
            ))}
          </select>
        </label>

        <div>
          <span className="text-sm font-bold">參與者</span>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {members.map((member) => {
              const selected = participantIds.includes(member.id);
              return (
                <button key={member.id} type="button" onClick={() => toggleParticipant(member.id)} className={`flex items-center gap-2 rounded-2xl border p-3 text-left transition ${selected ? "border-blue-500 bg-blue-50" : "border-slate-200 bg-white"}`}>
                  <Avatar member={member} size="sm" />
                  <div>
                    <p className="text-sm font-bold">{member.name}</p>
                    <p className="text-xs text-slate-500">{selected ? "已參與" : "未參與"}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label>
            <span className="text-sm font-bold">分類</span>
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-3 outline-none focus:border-blue-400">
              <option>餐飲</option>
              <option>交通</option>
              <option>住宿</option>
              <option>生活</option>
              <option>娛樂</option>
              <option>其他</option>
            </select>
          </label>
          <label>
            <span className="text-sm font-bold">日期</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-3 outline-none focus:border-blue-400" />
          </label>
        </div>

        <label className="block">
          <span className="text-sm font-bold">備註</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="可填寫地點、收據資訊或補充說明" className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-3 outline-none focus:border-blue-400" />
        </label>
      </Card>

      <Card>
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <h3 className="font-black">分帳預覽</h3>
            <p className="mt-1 text-xs text-slate-500">預設平均；直接改金額後會改為自訂分帳。</p>
          </div>
          <Button variant="secondary" className="shrink-0" onClick={resetToAverage}>
            平均分帳
          </Button>
        </div>
        <div className="space-y-2">
          {participantIds.map((memberId) => {
            const member = members.find((m) => m.id === memberId);
            return (
              <div key={memberId} className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3">
                <div className="flex items-center gap-2">
                  <Avatar member={member} size="sm" />
                  <span className="font-semibold">{member?.name}</span>
                </div>
                <div className="flex items-center rounded-xl border border-slate-200 bg-white px-3 py-2">
                  <span className="mr-1 text-sm font-bold text-slate-400">$</span>
                  <input
                    value={shareAmounts[memberId] ?? ""}
                    onChange={(e) => updateShare(memberId, e.target.value)}
                    inputMode="numeric"
                    className="w-20 bg-transparent text-right font-black outline-none"
                  />
                </div>
              </div>
            );
          })}
        </div>
        <div className={`mt-3 rounded-2xl p-3 text-sm font-bold ${shareDifference === 0 ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
          分攤合計 {currency(shareTotal)}；{shareDifference === 0 ? "已符合總金額" : `還差 ${currency(shareDifference)}`}
        </div>
      </Card>

      <Button type="submit" variant="money" disabled={!canSubmit} className="w-full rounded-3xl py-4 text-base">
        <Plus className="h-6 w-6" />
        儲存這筆金額
      </Button>
      {success && (
        <div className="rounded-2xl bg-emerald-50 p-3 text-center text-sm font-bold text-emerald-700">已新增支出</div>
      )}
    </motion.form>
  );
}

function SettlementPage({ members, balances, settlements, viewerId, markAllPaid }) {
  const viewer = members.find((m) => m.id === viewerId) || members[0];
  const summary = getViewerSummary(viewer.id, settlements);

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
      <Card>
        <p className="text-sm font-semibold text-blue-700">結算</p>
        <h2 className="mt-1 text-2xl font-black">{viewer.name} 要付誰</h2>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="rounded-2xl bg-rose-50 p-3">
            <p className="text-xs font-semibold text-rose-700">我要付</p>
            <p className="mt-1 text-xl font-black text-rose-700">{currency(summary.payAmount)}</p>
          </div>
          <div className="rounded-2xl bg-emerald-50 p-3">
            <p className="text-xs font-semibold text-emerald-700">別人欠我</p>
            <p className="mt-1 text-xl font-black text-emerald-700">{currency(summary.receiveAmount)}</p>
          </div>
        </div>
      </Card>

      <Card>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-black">{viewer.name} 看到的付款清單</h3>
          <span className="text-xs font-semibold text-slate-500">個人視角</span>
        </div>
        {summary.toPay.length === 0 && summary.toReceive.length === 0 ? (
          <div className="rounded-2xl bg-emerald-50 p-5 text-center text-emerald-700">
            <CheckCircle2 className="mx-auto mb-2 h-8 w-8" />
            <p className="font-black">目前沒有欠款</p>
            <p className="mt-1 text-sm">這位成員沒有需要付款或收款的項目。</p>
          </div>
        ) : (
          <div className="space-y-3">
            {summary.toPay.map((item) => (
              <div key={item.id} className="rounded-2xl border border-rose-100 bg-rose-50 p-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <Avatar member={item.to} size="sm" />
                    <div>
                      <p className="font-bold">我要付給 {item.to.name}</p>
                      <p className="text-xs text-slate-500">{viewer.name} 欠對方</p>
                    </div>
                  </div>
                  <span className="text-lg font-black text-rose-600">{currency(item.amount)}</span>
                </div>
              </div>
            ))}
            {summary.toReceive.map((item) => (
              <div key={item.id} className="rounded-2xl border border-emerald-100 bg-emerald-50 p-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <Avatar member={item.from} size="sm" />
                    <div>
                      <p className="font-bold">{item.from.name} 要付給我</p>
                      <p className="text-xs text-slate-500">對方欠 {viewer.name}</p>
                    </div>
                  </div>
                  <span className="text-lg font-black text-emerald-600">{currency(item.amount)}</span>
                </div>
              </div>
            ))}
            <Button onClick={markAllPaid} className="w-full">
              <CheckCircle2 className="h-5 w-5" />
              標記已付款
            </Button>
          </div>
        )}
      </Card>

      <Card>
        <h3 className="mb-3 font-black">全體結算建議</h3>
        <div className="space-y-3">
          {settlements.length === 0 ? (
            <p className="rounded-2xl bg-slate-50 p-3 text-sm text-slate-500">目前全體已平衡。</p>
          ) : (
            settlements.map((item) => (
              <div key={item.id} className="flex items-center justify-between rounded-2xl bg-slate-50 p-3">
                <div className="flex items-center gap-2 text-sm font-bold">
                  <span>{item.from.name}</span>
                  <ArrowRight className="h-4 w-4 text-slate-400" />
                  <span>{item.to.name}</span>
                </div>
                <span className="font-black">{currency(item.amount)}</span>
              </div>
            ))
          )}
        </div>
      </Card>

      <Card>
        <h3 className="mb-3 font-black">成員結餘</h3>
        <div className="space-y-3">
          {members.map((member) => {
            const net = balances[member.id]?.net || 0;
            return (
              <div key={member.id} className="flex items-center justify-between rounded-2xl bg-slate-50 p-3">
                <div className="flex items-center gap-3">
                  <Avatar member={member} />
                  <div>
                    <p className="font-bold">{member.name}</p>
                    <p className="text-xs text-slate-500">{net >= 0 ? "淨應收" : "淨應付"}</p>
                  </div>
                </div>
                <p className={`text-lg font-black ${net >= 0 ? "text-emerald-600" : "text-rose-600"}`}>{currency(net)}</p>
              </div>
            );
          })}
        </div>
      </Card>
    </motion.div>
  );
}

export default function QianQianApp() {
  const [activeTab, setActiveTab] = useState("home");
  const [members, setMembers] = useState(defaultMembers);
  const [expenses, setExpenses] = useState(defaultExpenses);
  const [viewerId, setViewerId] = useState(loadViewerId());
  const [syncStatus, setSyncStatus] = useState(hasFirebaseConfig ? "connecting" : "local");

  useEffect(() => {
    if (!groupDocRef) {
      const saved = loadState();
      if (saved?.members?.length && Array.isArray(saved.expenses)) {
        setMembers(saved.members);
        setExpenses(saved.expenses);
      }
      return;
    }

    setSyncStatus("connecting");

    const unsubscribe = onSnapshot(
      groupDocRef,
      async (snapshot) => {
        if (snapshot.exists()) {
          const data = snapshot.data();
          setMembers(Array.isArray(data.members) && data.members.length ? data.members : defaultMembers);
          setExpenses(Array.isArray(data.expenses) ? data.expenses : []);
          setSyncStatus("synced");
          return;
        }

        try {
          await saveCloudState(defaultMembers, defaultExpenses);
          setMembers(defaultMembers);
          setExpenses(defaultExpenses);
          setSyncStatus("synced");
        } catch (error) {
          console.error("Create cloud state error:", error);
          setSyncStatus("error");
        }
      },
      (error) => {
        console.error("Firebase sync error:", error);
        setSyncStatus("error");
      }
    );

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    localStorage.setItem(VIEWER_STORAGE_KEY, viewerId);
  }, [viewerId]);

  useEffect(() => {
    if (!members.some((member) => member.id === viewerId)) {
      setViewerId(members[0]?.id || "");
    }
  }, [members, viewerId]);

  const balances = useMemo(() => calculateBalances(members, expenses), [members, expenses]);
  const settlements = useMemo(() => calculateSettlements(members, balances), [members, balances]);

  const addMember = async (name) => {
    const palette = [
      "from-violet-500 to-purple-500",
      "from-amber-500 to-orange-500",
      "from-sky-500 to-blue-500",
      "from-lime-500 to-green-500",
      "from-fuchsia-500 to-pink-500",
    ];
    const member = {
      id: `m-${Date.now()}`,
      name,
      color: palette[members.length % palette.length],
      joinedAt: today(),
      active: true,
    };
    const nextMembers = [...members, member];
    setMembers(nextMembers);
    try {
      await saveCloudState(nextMembers, expenses);
    } catch (error) {
      console.error("Add member error:", error);
      setSyncStatus("error");
    }
  };

  const renameMember = async (memberId, name) => {
    const nextMembers = members.map((member) => (member.id === memberId ? { ...member, name } : member));
    setMembers(nextMembers);
    try {
      await saveCloudState(nextMembers, expenses);
    } catch (error) {
      console.error("Rename member error:", error);
      setSyncStatus("error");
    }
  };

  const deleteMember = async (memberId) => {
    const hasExpense = expenses.some((expense) => expense.payerId === memberId || expense.participantIds.includes(memberId));
    if (hasExpense) {
      alert("此成員已有支出紀錄，為避免歷史帳目錯亂，不能直接刪除。正式版可改為『標記離開』。");
      return;
    }
    const nextMembers = members.filter((member) => member.id !== memberId);
    setMembers(nextMembers);
    try {
      await saveCloudState(nextMembers, expenses);
    } catch (error) {
      console.error("Delete member error:", error);
      setSyncStatus("error");
    }
  };

  const addExpense = async (expense) => {
    const nextExpenses = [
      {
        id: `e-${Date.now()}`,
        ...expense,
      },
      ...expenses,
    ];
    setExpenses(nextExpenses);
    try {
      await saveCloudState(members, nextExpenses);
      setActiveTab("home");
    } catch (error) {
      console.error("Add expense error:", error);
      setSyncStatus("error");
    }
  };

  const deleteExpense = async (expenseId) => {
    const nextExpenses = expenses.filter((expense) => expense.id !== expenseId);
    setExpenses(nextExpenses);
    try {
      await saveCloudState(members, nextExpenses);
    } catch (error) {
      console.error("Delete expense error:", error);
      setSyncStatus("error");
    }
  };

  const markAllPaid = () => {
    alert("已標記付款。此 MVP 先以提示示範，正式版可建立付款紀錄與收款方確認流程。");
  };

  return (
    <AppShell
      activeTab={activeTab}
      setActiveTab={setActiveTab}
      members={members}
      viewerId={viewerId}
      setViewerId={setViewerId}
      syncStatus={syncStatus}
    >
      {activeTab === "home" && <HomePage members={members} expenses={expenses} balances={balances} settlements={settlements} viewerId={viewerId} setActiveTab={setActiveTab} deleteExpense={deleteExpense} />}
      {activeTab === "group" && <GroupPage members={members} expenses={expenses} balances={balances} addMember={addMember} renameMember={renameMember} deleteMember={deleteMember} setActiveTab={setActiveTab} />}
      {activeTab === "add" && <AddExpensePage members={members} addExpense={addExpense} />}
      {activeTab === "settle" && <SettlementPage members={members} balances={balances} settlements={settlements} viewerId={viewerId} markAllPaid={markAllPaid} />}
    </AppShell>
  );
}
