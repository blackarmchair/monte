import { contextBridge, ipcRenderer } from 'electron'
import type { MonteApi } from '@monte/core/types'

const api: MonteApi = {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: patch => ipcRenderer.invoke('settings:set', patch),
  setGuest: on => ipcRenderer.invoke('guest:set', on),
  findUser: username => ipcRenderer.invoke('sleeper:findUser', username),
  listLeagues: userId => ipcRenderer.invoke('sleeper:leagues', userId),
  leagueContext: (leagueId, userId) => ipcRenderer.invoke('league:context', leagueId, userId),
  runPickOdds: (leagueId, opts) => ipcRenderer.invoke('engine:bb', leagueId, opts),
  runPwopr: leagueId => ipcRenderer.invoke('engine:pwopr', leagueId),
  leagueOverview: leagueId => ipcRenderer.invoke('league:overview', leagueId),
  startSit: (leagueId, userId) => ipcRenderer.invoke('league:startSit', leagueId, userId),
  trades: (leagueId, userId) => ipcRenderer.invoke('league:trades', leagueId, userId),
  draft: (leagueId, userId, draftId) => ipcRenderer.invoke('league:draft', leagueId, userId, draftId),
  draftPicks: draftId => ipcRenderer.invoke('draft:picks', draftId),
  ranks: (leagueId, userId) => ipcRenderer.invoke('league:ranks', leagueId, userId),
  searchPlayers: query => ipcRenderer.invoke('players:search', query),
  playerInfo: id => ipcRenderer.invoke('players:info', id),
  playerGames: (id, season) => ipcRenderer.invoke('players:games', id, season),
  bundledInjuries: () => ipcRenderer.invoke('injuries:bundled'),
  chooseRanksFile: () => ipcRenderer.invoke('ranks:choose'),
  ranksFileInfo: () => ipcRenderer.invoke('ranks:info'),
  connectSleeper: token => ipcRenderer.invoke('sleeper:connect', token),
  signInSleeper: () => ipcRenderer.invoke('sleeper:signIn'),
  disconnectSleeper: () => ipcRenderer.invoke('sleeper:disconnect'),
  leagueWeek: (leagueId, week) => ipcRenderer.invoke('league:week', leagueId, week),
  leagueSchedule: leagueId => ipcRenderer.invoke('league:schedule', leagueId),
  leagueTrades: leagueId => ipcRenderer.invoke('league:leagueTrades', leagueId),
  leagueRules: leagueId => ipcRenderer.invoke('league:rules', leagueId),
  proposeTrade: p => ipcRenderer.invoke('sleeper:propose', p),
  setLineup: w => ipcRenderer.invoke('sleeper:lineup', w),
  answerOffer: a => ipcRenderer.invoke('sleeper:answer', a),
  sendWaiverClaim: c => ipcRenderer.invoke('sleeper:claim', c),
  cancelWaiverClaim: r => ipcRenderer.invoke('sleeper:cancelClaim', r),
  updateWaiverBid: (r, bid) => ipcRenderer.invoke('sleeper:claimBid', r, bid),
  moveIr: m => ipcRenderer.invoke('sleeper:ir', m),
  moveTaxi: m => ipcRenderer.invoke('sleeper:taxi', m),
  setTradeBlock: w => ipcRenderer.invoke('sleeper:block', w),
  updateState: () => ipcRenderer.invoke('update:state'),
  checkForUpdate: () => ipcRenderer.invoke('update:check'),
  downloadUpdate: () => ipcRenderer.invoke('update:download'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdateChanged: cb => {
    const h = (_e: unknown, state: Parameters<typeof cb>[0]) => cb(state)
    ipcRenderer.on('update:changed', h)
    return () => ipcRenderer.removeListener('update:changed', h)
  },
  setSheetLink: link => ipcRenderer.invoke('ranks:link', link),
  trackRecord: userId => ipcRenderer.invoke('league:trackRecord', userId),
  leaguePlayoffs: leagueId => ipcRenderer.invoke('league:playoffs', leagueId),
  portfolio: userId => ipcRenderer.invoke('me:portfolio', userId),
  scout: (userId, refresh) => ipcRenderer.invoke('scout:dossier', userId, refresh),
  marketTrades: (playerId, superflex) => ipcRenderer.invoke('market:trades', playerId, superflex),
  playerNews: (playerId, refresh) => ipcRenderer.invoke('players:news', playerId, refresh),
  nflWeek: week => ipcRenderer.invoke('nfl:week', week),
  nflGame: (leagueId, gameId) => ipcRenderer.invoke('nfl:game', leagueId, gameId),
  waiverDesk: (leagueId, userId) => ipcRenderer.invoke('league:waivers', leagueId, userId),
  chatInbox: () => ipcRenderer.invoke('chat:inbox'),
  chatThread: (ref, before) => ipcRenderer.invoke('chat:thread', ref, before),
  chatSend: (ref, text) => ipcRenderer.invoke('chat:send', ref, text),
  chatSendPicture: (ref, picture, text) => ipcRenderer.invoke('chat:sendPicture', ref, picture, text),
  chatReact: (ref, messageId, reaction, on) => ipcRenderer.invoke('chat:react', ref, messageId, reaction, on),
  chatMarkRead: (ref, messageId) => ipcRenderer.invoke('chat:markRead', ref, messageId),
  onChatNews: cb => {
    const h = (_e: unknown, open: string | null) => cb(open)
    ipcRenderer.on('chat:news', h)
    return () => ipcRenderer.removeListener('chat:news', h)
  },
  onOpenLeague: cb => {
    const h = (_e: unknown, leagueId: string) => cb(leagueId)
    ipcRenderer.on('offers:open', h)
    return () => ipcRenderer.removeListener('offers:open', h)
  },
  onRanksFileChanged: cb => {
    const h = (_e: unknown, info: Parameters<typeof cb>[0]) => cb(info)
    ipcRenderer.on('ranks:changed', h)
    return () => ipcRenderer.removeListener('ranks:changed', h)
  },
}

contextBridge.exposeInMainWorld('monte', api)
