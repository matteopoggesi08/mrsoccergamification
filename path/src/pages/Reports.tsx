import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Download,
  FileText,
  Users,
  Trophy,
  Activity,
  CircleDollarSign,
  ClipboardList,
  CalendarDays,
  FileSpreadsheet
} from 'lucide-react';
import { useParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { Page } from '../components/Layout';
import { useSeason } from '../hooks/useSeason';
import { makePdf } from '../lib/pdf';
import { date, money, isoDate } from '../lib/utils';
import { Center } from '../components/ui';
import { useToast } from '../components/Toast';
import * as XLSX from 'xlsx';

async function fetchAllAttendanceRecords(seasonId: string) {
  const pageSize = 1000;
  let start = 0;
  const allRecords: any[] = [];

  while (true) {
    const { data, error } = await supabase
      .from('attendance_records')
      .select('*,sessions!inner(season_id,session_date,session_type)')
      .eq('sessions.season_id', seasonId)
      .order('id', { ascending: true })
      .range(start, start + pageSize - 1);

    if (error) throw error;

    const page = data || [];
    allRecords.push(...page);

    if (page.length < pageSize) break;
    start += pageSize;
  }

  return allRecords;
}

const absenceReasonLabel = (reason: string | null | undefined) => {
  const labels: Record<string, string> = {
    INJURED: 'ASSENTE INFORTUNATO',
    OTHER: 'ASSENTE ALTRO MOTIVO',
    UNJUSTIFIED: 'ASSENTE INGIUSTIFICATO'
  };

  return labels[reason || ''] || 'ASSENTE';
};

const excelDate = (value: string) => new Date(`${value}T12:00:00`);

export default function Reports() {
  const { seasonId } = useParams();
  const { season, loading } = useSeason(seasonId);
  const toast = useToast();

  const [players, setPlayers] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [loads, setLoads] = useState<any[]>([]);
  const [att, setAtt] = useState<any[]>([]);
  const [matches, setMatches] = useState<any[]>([]);
  const [stats, setStats] = useState<any[]>([]);
  const [fines, setFines] = useState<any[]>([]);
  const [rank, setRank] = useState<any[]>([]);
  const [events, setEvents] = useState<any[]>([]);
  const [yoyo, setYoyo] = useState<any[]>([]);
  const [staff, setStaff] = useState<any[]>([]);
  const [staffAtt, setStaffAtt] = useState<any[]>([]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState(isoDate());
  const [player, setPlayer] = useState('ALL');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!seasonId) return;

    async function load() {
      try {
        const [p, s, l, attendanceData, m, st, f, r, e, y, sf, sa] = await Promise.all([
          supabase.from('players').select('*').eq('season_id', seasonId),
          supabase.from('sessions').select('*').eq('season_id', seasonId).order('session_date'),
          supabase
            .from('player_session_loads')
            .select('*,sessions!inner(season_id,session_date,session_type)')
            .eq('sessions.season_id', seasonId),
          fetchAllAttendanceRecords(seasonId!),
          supabase
            .from('matches')
            .select('*,sessions!inner(season_id,session_date)')
            .eq('sessions.season_id', seasonId),
          supabase
            .from('match_player_stats')
            .select('*,matches!inner(session_id,sessions!inner(season_id,session_date))')
            .eq('matches.sessions.season_id', seasonId),
          supabase.from('fine_balances').select('*').eq('season_id', seasonId),
          supabase
            .from('training_leaderboard_v3')
            .select('*')
            .eq('season_id', seasonId)
            .order('final_points', { ascending: false }),
          supabase
            .from('match_events')
            .select('*,matches!inner(session_id,sessions!inner(season_id,session_date))')
            .eq('matches.sessions.season_id', seasonId),
          supabase
            .from('yoyo_ir1_results')
            .select('*,players(first_name,last_name)')
            .eq('season_id', seasonId),
          supabase.from('technical_staff').select('*').eq('season_id', seasonId).order('last_name'),
          supabase
            .from('staff_attendance')
            .select('*,sessions!inner(season_id,session_date,session_type)')
            .eq('sessions.season_id', seasonId)
        ]);

        const firstError =
          p.error ||
          s.error ||
          l.error ||
          m.error ||
          st.error ||
          f.error ||
          r.error ||
          e.error ||
          y.error ||
          sf.error ||
          sa.error;

        if (firstError) {
          toast.push(firstError.message, 'error');
          return;
        }

        setPlayers(p.data || []);
        setSessions(s.data || []);
        setLoads(l.data || []);
        setAtt(attendanceData || []);
        setMatches(m.data || []);
        setStats(st.data || []);
        setFines(f.data || []);
        setRank(r.data || []);
        setEvents(e.data || []);
        setYoyo(y.data || []);
        setStaff(sf.data || []);
        setStaffAtt(sa.data || []);
      } catch (error: any) {
        console.error('Errore caricamento report:', error);
        toast.push(error?.message || 'Errore durante il caricamento del report', 'error');
      }
    }

    load();
  }, [seasonId]);

  const competitionLabel = (value: string | null | undefined) =>
    ({
      FRIENDLY: 'Amichevole',
      CUP: 'Coppa',
      LEAGUE: 'Campionato',
      CUP_2: 'Coppa 2'
    } as Record<string, string>)[value || ''] || 'Non specificata';

  const inPeriod = (value: string) => !from || value >= from;
  const beforeTo = (value: string) => !to || value <= to;

  const attendanceSessions = useMemo(
    () =>
      sessions.filter(
        session =>
          session.session_type === 'TRAINING' &&
          inPeriod(session.session_date) &&
          beforeTo(session.session_date)
      ),
    [sessions, from, to]
  );

  const attendanceRows = useMemo(() => {
    const activePlayers = players.filter(item => item.status === 'ACTIVE');
    const activeStaff = staff.filter(item => item.status === 'ACTIVE');

    const playerRows = activePlayers.map(item => {
      const values = attendanceSessions.map(session => {
        const record = att.find(
          row => row.player_id === item.id && row.session_id === session.id
        );

        if (record?.status === 'PRESENT') return 'PRESENTE';
        if (record?.status === 'ABSENT') return absenceReasonLabel(record.absence_reason);
        return 'NON REGISTRATO';
      });

      return {
        type: 'Giocatore',
        name: `${item.first_name} ${item.last_name}`,
        values,
        present: values.filter(value => value === 'PRESENTE').length,
        absent: values.filter(value => value.startsWith('ASSENTE')).length,
        notRegistered: values.filter(value => value === 'NON REGISTRATO').length
      };
    });

    const staffRows = activeStaff.map(item => {
      const values = attendanceSessions.map(session => {
        const record = staffAtt.find(
          row => row.staff_id === item.id && row.session_id === session.id
        );

        if (record?.status === 'PRESENT') return 'PRESENTE';
        if (record?.status === 'ABSENT') return absenceReasonLabel(record.absence_reason);
        return 'NON REGISTRATO';
      });

      return {
        type: 'Staff',
        name: `${item.first_name} ${item.last_name}`,
        values,
        present: values.filter(value => value === 'PRESENTE').length,
        absent: values.filter(value => value.startsWith('ASSENTE')).length,
        notRegistered: values.filter(value => value === 'NON REGISTRATO').length
      };
    });

    return [...playerRows, ...staffRows];
  }, [players, staff, att, staffAtt, attendanceSessions]);

  function exportAttendanceExcel() {
    const workbook = XLSX.utils.book_new();

    const headers: any[] = [
      'Tipo',
      'Nome',
      ...attendanceSessions.map(session => excelDate(session.session_date)),
      'Presenze',
      'Assenze',
      'Non registrate',
      '% Presenza'
    ];

    const rows = attendanceRows.map(row => {
      const registered = row.present + row.absent;
      const percentage = registered
        ? Number(((row.present / registered) * 100).toFixed(1))
        : 0;

      return [
        row.type,
        row.name,
        ...row.values,
        row.present,
        row.absent,
        row.notRegistered,
        percentage
      ];
    });

    const worksheet = XLSX.utils.aoa_to_sheet([headers, ...rows], {
      cellDates: true
    });

    attendanceSessions.forEach((session, index) => {
      const cellAddress = XLSX.utils.encode_cell({ r: 0, c: index + 2 });
      const cell = worksheet[cellAddress];

      if (cell) {
        cell.t = 'd';
        cell.v = excelDate(session.session_date);
        cell.z = 'dd/mm/yyyy';
      }
    });

    worksheet['!freeze'] = { xSplit: 2, ySplit: 1 };
    worksheet['!autofilter'] = {
      ref: XLSX.utils.encode_range({
        s: { r: 0, c: 0 },
        e: { r: rows.length, c: headers.length - 1 }
      })
    };
    worksheet['!cols'] = [
      { wch: 14 },
      { wch: 28 },
      ...attendanceSessions.map(() => ({ wch: 24 })),
      { wch: 12 },
      { wch: 10 },
      { wch: 16 },
      { wch: 12 }
    ];

    XLSX.utils.book_append_sheet(workbook, worksheet, 'Presenze');

    const summary = attendanceRows.map(row => {
      const registered = row.present + row.absent;
      const percentage = registered
        ? Number(((row.present / registered) * 100).toFixed(1))
        : 0;

      return {
        Tipo: row.type,
        Nome: row.name,
        Presenze: row.present,
        Assenze: row.absent,
        'Non registrate': row.notRegistered,
        '% Presenza': percentage
      };
    });

    const summaryWorksheet = XLSX.utils.json_to_sheet(summary);
    summaryWorksheet['!cols'] = [
      { wch: 14 },
      { wch: 28 },
      { wch: 12 },
      { wch: 10 },
      { wch: 16 },
      { wch: 12 }
    ];
    XLSX.utils.book_append_sheet(workbook, summaryWorksheet, 'Riepilogo');

    const meta = [
      ['Squadra', season?.team_name || ''],
      ['Stagione', season?.sporting_year || ''],
      ['Periodo da', from ? excelDate(from) : 'Inizio stagione'],
      ['Periodo a', to ? excelDate(to) : 'Oggi'],
      ['Allenamenti considerati', attendanceSessions.length],
      ['Legenda', 'PRESENTE / ASSENTE INFORTUNATO / ASSENTE ALTRO MOTIVO / ASSENTE INGIUSTIFICATO / NON REGISTRATO'],
      ['Calcolo percentuale', 'Presenze diviso il totale delle sole registrazioni presenti o assenti. Le voci NON REGISTRATO non entrano nel calcolo.']
    ];

    const metaWorksheet = XLSX.utils.aoa_to_sheet(meta, { cellDates: true });
    metaWorksheet['!cols'] = [{ wch: 24 }, { wch: 110 }];

    if (from && metaWorksheet.B3) {
      metaWorksheet.B3.t = 'd';
      metaWorksheet.B3.v = excelDate(from);
      metaWorksheet.B3.z = 'dd/mm/yyyy';
    }

    if (to && metaWorksheet.B4) {
      metaWorksheet.B4.t = 'd';
      metaWorksheet.B4.v = excelDate(to);
      metaWorksheet.B4.z = 'dd/mm/yyyy';
    }

    XLSX.utils.book_append_sheet(workbook, metaWorksheet, 'Info');

    XLSX.writeFile(
      workbook,
      `report-presenze-${season?.team_name || 'squadra'}-${from || 'inizio'}-${to || 'oggi'}.xlsx`,
      { cellDates: true }
    );

    toast.push('Report Excel generato', 'success');
  }

  const matchSessions = useMemo(
    () =>
      matches
        .filter(
          match =>
            inPeriod(match.sessions?.session_date) &&
            beforeTo(match.sessions?.session_date)
        )
        .sort((a, b) =>
          (a.sessions?.session_date || '').localeCompare(
            b.sessions?.session_date || ''
          )
        ),
    [matches, from, to]
  );

  const activePlayers = useMemo(
    () =>
      players
        .filter(item => item.status === 'ACTIVE')
        .sort((a, b) =>
          `${a.last_name} ${a.first_name}`.localeCompare(
            `${b.last_name} ${b.first_name}`
          )
        ),
    [players]
  );

  const minutesRows = useMemo(
    () =>
      activePlayers.map(item => {
        const perMatch = matchSessions.map(match => {
          const statistic = stats.find(
            row => row.match_id === match.id && row.player_id === item.id
          );
          return Number(statistic?.minutes_played) || 0;
        });

        return {
          id: item.id,
          name: `${item.first_name} ${item.last_name}`,
          perMatch,
          total: perMatch.reduce((sum, value) => sum + value, 0)
        };
      }),
    [activePlayers, matchSessions, stats]
  );

  function exportMinutesExcel() {
    const workbook = XLSX.utils.book_new();
    const headers = [
      'Giocatore',
      ...matchSessions.map(
        match =>
          `${date(match.sessions.session_date)} · ${match.opponent || 'Partita'} · ${competitionLabel(match.competition_type)}`
      ),
      'Totale minuti'
    ];
    const rows = minutesRows.map(row => [row.name, ...row.perMatch, row.total]);
    const worksheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);

    worksheet['!freeze'] = { xSplit: 1, ySplit: 1 };
    worksheet['!autofilter'] = {
      ref: XLSX.utils.encode_range({
        s: { r: 0, c: 0 },
        e: { r: rows.length, c: headers.length - 1 }
      })
    };
    worksheet['!cols'] = [
      { wch: 28 },
      ...matchSessions.map(() => ({ wch: 23 })),
      { wch: 16 }
    ];

    XLSX.utils.book_append_sheet(workbook, worksheet, 'Minutaggi');

    const perMatchRows = matchSessions.map(match => ({
      Data: date(match.sessions.session_date),
      Avversario: match.opponent || '',
      Competizione: competitionLabel(match.competition_type),
      Campo:
        match.venue === 'HOME'
          ? 'Casa'
          : match.venue === 'AWAY'
            ? 'Trasferta'
            : '',
      Risultato: `${match.home_score ?? '—'} - ${match.away_score ?? '—'}`,
      Giocatori_con_minuti: stats.filter(
        statistic =>
          statistic.match_id === match.id &&
          Number(statistic.minutes_played) > 0
      ).length,
      Minuti_squadra: stats
        .filter(statistic => statistic.match_id === match.id)
        .reduce(
          (sum, statistic) => sum + (Number(statistic.minutes_played) || 0),
          0
        )
    }));

    const matchesWorksheet = XLSX.utils.json_to_sheet(
      perMatchRows.length
        ? perMatchRows
        : [{ Nota: 'Nessuna partita nel periodo selezionato' }]
    );
    matchesWorksheet['!cols'] = [
      { wch: 14 },
      { wch: 24 },
      { wch: 18 },
      { wch: 14 },
      { wch: 14 },
      { wch: 20 },
      { wch: 18 }
    ];
    XLSX.utils.book_append_sheet(workbook, matchesWorksheet, 'Partite');

    const infoWorksheet = XLSX.utils.aoa_to_sheet([
      ['Squadra', season?.team_name || ''],
      ['Stagione', season?.sporting_year || ''],
      ['Periodo da', from || 'Inizio stagione'],
      ['Periodo a', to || 'Oggi'],
      ['Partite considerate', matchSessions.length],
      [
        'Nota',
        'Minuti letti dalle statistiche partita registrate. I valori mancanti sono considerati 0.'
      ]
    ]);
    infoWorksheet['!cols'] = [{ wch: 24 }, { wch: 70 }];
    XLSX.utils.book_append_sheet(workbook, infoWorksheet, 'Info');

    XLSX.writeFile(
      workbook,
      `report-minutaggi-${season?.team_name || 'squadra'}-${from || 'inizio'}-${to || 'oggi'}.xlsx`
    );
    toast.push('Report minutaggi Excel generato', 'success');
  }

  function report(kind: string) {
    setBusy(true);
    const selectedPlayers = players.filter(
      item =>
        item.status === 'ACTIVE' &&
        (player === 'ALL' || item.id === player)
    );
    const selectedSessions = sessions.filter(
      item => inPeriod(item.session_date) && beforeTo(item.session_date)
    );
    const selectedLoads = loads.filter(
      item =>
        inPeriod(item.sessions?.session_date) &&
        beforeTo(item.sessions?.session_date) &&
        (player === 'ALL' || item.player_id === player)
    );
    const selectedAttendance = att.filter(
      item =>
        inPeriod(item.sessions?.session_date) &&
        beforeTo(item.sessions?.session_date) &&
        (player === 'ALL' || item.player_id === player)
    );
    const selectedMatches = matches.filter(
      item =>
        inPeriod(item.sessions?.session_date) &&
        beforeTo(item.sessions?.session_date)
    );
    const selectedStats = stats.filter(
      item =>
        inPeriod(item.matches?.sessions?.session_date) &&
        beforeTo(item.matches?.sessions?.session_date) &&
        (player === 'ALL' || item.player_id === player)
    );
    const selectedFines = fines.filter(
      item =>
        inPeriod(item.issued_at.slice(0, 10)) &&
        beforeTo(item.issued_at.slice(0, 10)) &&
        (player === 'ALL' || item.player_id === player)
    );
    const loadsForPlayer = (playerId: string) =>
      loads.filter(
        item =>
          item.player_id === playerId &&
          inPeriod(item.sessions?.session_date) &&
          beforeTo(item.sessions?.session_date)
      );

    const sections: any[] = [];
    sections.push({
      title: 'Periodo',
      lines: [`${from || 'Inizio stagione'} → ${to || 'oggi'}`]
    });

    if (kind === 'season' || kind === 'players') {
      sections.push({
        title: 'Rosa',
        lines: selectedPlayers.map(
          item =>
            `${item.first_name} ${item.last_name}${item.shirt_number ? ` · #${item.shirt_number}` : ''} · ${item.position || '—'}`
        )
      });
    }

    if (kind === 'season' || kind === 'sessions') {
      sections.push({
        title: 'Sedute',
        lines: selectedSessions.map(
          item =>
            `${date(item.session_date)} · ${item.session_type === 'TRAINING' ? 'Allenamento' : 'Partita'} · ${item.title || ''}`
        )
      });
    }

    if (kind === 'season' || kind === 'attendance') {
      sections.push({
        title: 'Presenze',
        lines: selectedAttendance.map(item => {
          const foundPlayer = players.find(row => row.id === item.player_id);
          const status =
            item.status === 'PRESENT'
              ? 'PRESENTE'
              : absenceReasonLabel(item.absence_reason);
          return `${date(item.sessions.session_date)} · ${foundPlayer?.first_name || ''} ${foundPlayer?.last_name || ''} · ${status}`;
        })
      });
    }

    if (kind === 'season' || kind === 'workload') {
      const rpeRows = selectedLoads.filter(item => item.rpe != null);
      sections.push({
        title: 'Carichi',
        lines: [
          `Carico totale: ${Math.round(selectedLoads.reduce((sum, item) => sum + (Number(item.load) || 0), 0))} AU`,
          `Durata totale: ${Math.round(selectedLoads.reduce((sum, item) => sum + (Number(item.duration_minutes) || 0), 0))} minuti`,
          `RPE medio: ${rpeRows.length ? (rpeRows.reduce((sum, item) => sum + Number(item.rpe), 0) / rpeRows.length).toFixed(1) : '—'}`,
          ...selectedLoads.map(
            item =>
              `${date(item.sessions.session_date)} · RPE ${item.rpe ?? '—'} × ${item.duration_minutes}' = ${item.load ?? 0} AU`
          )
        ]
      });
    }

    if (kind === 'season' || kind === 'minutes') {
      sections.push({
        title: 'Minutaggi',
        lines: selectedStats.map(item => {
          const foundPlayer = players.find(row => row.id === item.player_id);
          return `${date(item.matches.sessions.session_date)} · ${foundPlayer?.first_name || ''} ${foundPlayer?.last_name || ''} · ${item.minutes_played || 0}' · RPE ${item.rpe ?? '—'}`;
        })
      });
    }

    if (kind === 'season' || kind === 'leaderboard') {
      sections.push({
        title: 'Classifica',
        lines: rank.map(
          (item, index) =>
            `${index + 1}. ${item.first_name} ${item.last_name} · ${item.final_points} pt · ${item.wins}V ${item.draws}P ${item.losses}S · GF ${item.gf} GA ${item.ga}`
        )
      });
    }

    if (kind === 'season' || kind === 'tests') {
      sections.push({
        title: 'Test fisici · Yo-Yo IR1',
        lines: yoyo
          .filter(
            item =>
              inPeriod(item.test_date) &&
              beforeTo(item.test_date) &&
              (player === 'ALL' || item.player_id === player)
          )
          .map(
            item =>
              `${date(item.test_date)} · ${item.players?.first_name || ''} ${item.players?.last_name || ''} · ${item.distance_m} m${item.final_level ? ` · Livello ${item.final_level}` : ''}`
          )
      });
    }

    if (kind === 'season' || kind === 'fines') {
      sections.push({
        title: 'Multe',
        lines: selectedFines.map(item => {
          const foundPlayer = players.find(row => row.id === item.player_id);
          return `${foundPlayer?.first_name || ''} ${foundPlayer?.last_name || ''} · ${money(Number(item.amount))} · pagato ${money(Number(item.paid))} · residuo ${money(Number(item.residual))}`;
        })
      });
    }

    if (kind === 'player_stats') {
      sections.push({
        title: 'Statistiche giocatori',
        lines: selectedPlayers.map(item => {
          const playerStats = selectedStats.filter(row => row.player_id === item.id);
          const playerLoads = loadsForPlayer(item.id);
          const playerAttendance = selectedAttendance.filter(
            row => row.player_id === item.id
          );
          const called = playerStats.length;
          const starters = playerStats.filter(row => row.started).length;
          const minutes = playerStats.reduce(
            (sum, row) => sum + (Number(row.minutes_played) || 0),
            0
          );
          const goals = events.filter(
            row =>
              row.player_id === item.id &&
              row.event_type === 'GOAL' &&
              inPeriod(row.matches?.sessions?.session_date) &&
              beforeTo(row.matches?.sessions?.session_date)
          ).length;
          const presences = playerAttendance.filter(
            row => row.status === 'PRESENT'
          ).length;

          return `${item.first_name} ${item.last_name} · Partite ${called} · Titolare ${starters} · Minuti ${minutes} · Gol ${goals} · Presenze ${presences}/${playerAttendance.length} · Carico ${Math.round(playerLoads.reduce((sum, row) => sum + (Number(row.load) || 0), 0))} AU`;
        })
      });
    }

    if (kind === 'team_trend') {
      const byDay = new Map<string, { load: number; duration: number; rpe: number[] }>();

      for (const item of selectedLoads) {
        const day = item.sessions?.session_date;
        if (!day) continue;
        const value = byDay.get(day) || { load: 0, duration: 0, rpe: [] };
        value.load += Number(item.load) || 0;
        value.duration += Number(item.duration_minutes) || 0;
        if (item.rpe != null) value.rpe.push(Number(item.rpe));
        byDay.set(day, value);
      }

      sections.push({
        title: 'Andamento squadra',
        lines: [...byDay.entries()].sort().map(
          ([day, value]) =>
            `${date(day)} · Carico ${Math.round(value.load)} AU · Volume ${value.duration} min · RPE medio ${value.rpe.length ? (value.rpe.reduce((sum, item) => sum + item, 0) / value.rpe.length).toFixed(1) : '—'}`
        )
      });
    }

    makePdf(
      `Report ${kind === 'season' ? 'stagione' : kind}`,
      sections,
      `soccermrgamification-${kind}.pdf`,
      { team: season!.team_name, season: season!.sporting_year }
    );
    setBusy(false);
  }

  if (loading || !season) return <Center />;

  return (
    <Page
      season={season}
      title="Report"
      sub="PDF professionali e tabella presenze/assenze in formato consultabile ed esportabile"
    >
      <div className="filters">
        <label className="filter-label">
          Da
          <input type="date" value={from} onChange={event => setFrom(event.target.value)} />
        </label>
        <label className="filter-label">
          A
          <input type="date" value={to} onChange={event => setTo(event.target.value)} />
        </label>
        <select value={player} onChange={event => setPlayer(event.target.value)}>
          <option value="ALL">Tutta la squadra</option>
          {players
            .filter(item => item.status === 'ACTIVE')
            .map(item => (
              <option key={item.id} value={item.id}>
                {item.first_name} {item.last_name}
              </option>
            ))}
        </select>
      </div>

      <div className="report-grid">
        {[
          ['season', 'Riepilogo stagione', FileText, 'Rosa, sedute, carichi, presenze, minuti, classifica e multe', 'pdf'],
          ['players', 'Rosa', Users, 'Elenco giocatori nel filtro', 'pdf'],
          ['sessions', 'Sedute', CalendarDays, 'Allenamenti e partite', 'pdf'],
          ['attendance', 'Presenze', ClipboardList, 'Presenze e assenze', 'pdf'],
          ['workload', 'Carichi', Activity, 'RPE, durata e session-RPE', 'pdf'],
          ['minutes', 'Minutaggi', BarChart3, 'Minuti e RPE partita', 'pdf'],
          ['leaderboard', 'Classifica', Trophy, 'Ranking partitelle', 'pdf'],
          ['fines', 'Multe', CircleDollarSign, 'Storico e pagamenti', 'pdf'],
          ['tests', 'Test fisici', Activity, 'Risultati Yo-Yo IR1', 'pdf'],
          ['player_stats', 'Statistiche giocatori', Users, 'Statistiche individuali complete', 'pdf'],
          ['team_trend', 'Andamento squadra', Activity, 'Trend carico, volume e RPE', 'pdf'],
          ['attendance_excel', 'Report presenze e assenze', ClipboardList, 'Scarica il report completo in formato Excel', 'excel'],
          ['minutes_excel', 'Report minutaggi partita', FileSpreadsheet, 'Minuti per giocatore, partita per partita e totale in Excel', 'excel']
        ].map(([key, label, Icon, description, format]: any) => (
          <button
            className="report-card"
            key={key}
            onClick={() =>
              format === 'excel'
                ? key === 'attendance_excel'
                  ? exportAttendanceExcel()
                  : exportMinutesExcel()
                : report(key)
            }
            disabled={busy}
          >
            <Icon />
            <b>{label}</b>
            <span>{description}</span>
            <small>
              <Download size={13} /> {format === 'excel' ? 'Scarica Excel' : 'Genera PDF'}
            </small>
          </button>
        ))}
      </div>
    </Page>
  );
}
