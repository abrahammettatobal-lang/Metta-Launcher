//! Tiempo de juego y sesiones a partir del historial de partidas.

use crate::db::Db;
use chrono::{DateTime, Datelike, Duration, Local, NaiveDate, Timelike, Utc};
use serde::Serialize;
use std::collections::{BTreeMap, HashMap};

#[derive(Debug, Clone)]
pub struct Session {
  pub instance_id: String,
  pub start: DateTime<Utc>,
  pub end: DateTime<Utc>,
  pub success: bool,
}

#[derive(Debug, Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct InstanceStats {
  pub instance_id: String,
  pub name: Option<String>,
  pub seconds: i64,
  pub sessions: u32,
  pub crashes: u32,
  pub longest_seconds: i64,
  pub last_played: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DayStats {
  pub date: String,
  pub seconds: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayStats {
  pub total_seconds: i64,
  pub week_seconds: i64,
  pub previous_week_seconds: i64,
  pub sessions: u32,
  pub crashes: u32,
  pub average_seconds: i64,
  pub longest_seconds: i64,
  pub current_streak: u32,
  pub best_streak: u32,
  pub days: Vec<DayStats>,
  /// Segundos jugados por hora del día (0–23).
  pub hours: Vec<i64>,
  /// Segundos por día de la semana, de lunes a domingo.
  pub weekdays: Vec<i64>,
  pub instances: Vec<InstanceStats>,
}

/// Reparte una sesión entre las horas locales que ocupa: `(día, hora, segundos)`.
fn split_by_hour(start: DateTime<Local>, end: DateTime<Local>) -> Vec<(NaiveDate, u32, i64)> {
  let mut out = Vec::new();
  let mut cur = start;
  while cur < end {
    let into_hour = (cur.minute() * 60 + cur.second().min(59)) as i64;
    let next = (cur + Duration::seconds((3600 - into_hour).max(1))).min(end);
    let secs = (next - cur).num_seconds();
    if secs > 0 {
      out.push((cur.date_naive(), cur.hour(), secs));
    }
    cur = next;
  }
  out
}

/// `(racha actual, mejor racha)`. La actual sigue viva si se jugó ayer.
fn streaks(days: &BTreeMap<NaiveDate, i64>, today: NaiveDate) -> (u32, u32) {
  let (mut best, mut run) = (0, 0);
  let mut prev: Option<NaiveDate> = None;
  for day in days.keys() {
    run = if prev.and_then(|p| p.succ_opt()) == Some(*day) { run + 1 } else { 1 };
    best = best.max(run);
    prev = Some(*day);
  }
  let alive = prev.is_some_and(|p| (today - p).num_days() <= 1);
  (if alive { run } else { 0 }, best)
}

pub fn compute(sessions: &[Session], names: &HashMap<String, String>, now: DateTime<Local>, window: i64) -> PlayStats {
  let today = now.date_naive();
  let mut by_day: BTreeMap<NaiveDate, i64> = BTreeMap::new();
  let mut hours = vec![0; 24];
  let mut weekdays = vec![0; 7];
  let mut by_instance: HashMap<&str, InstanceStats> = HashMap::new();
  let (mut total, mut longest, mut crashes) = (0, 0, 0);

  for s in sessions {
    let secs = (s.end - s.start).num_seconds().max(0);
    total += secs;
    longest = longest.max(secs);
    crashes += !s.success as u32;
    for (day, hour, part) in split_by_hour(s.start.with_timezone(&Local), s.end.with_timezone(&Local)) {
      *by_day.entry(day).or_default() += part;
      hours[hour as usize] += part;
      weekdays[day.weekday().num_days_from_monday() as usize] += part;
    }
    let i = by_instance.entry(&s.instance_id).or_insert_with(|| InstanceStats {
      instance_id: s.instance_id.clone(),
      name: names.get(&s.instance_id).cloned(),
      ..Default::default()
    });
    i.seconds += secs;
    i.sessions += 1;
    i.crashes += !s.success as u32;
    i.longest_seconds = i.longest_seconds.max(secs);
    let started = s.start.to_rfc3339();
    if i.last_played.as_ref().map_or(true, |l| *l < started) {
      i.last_played = Some(started);
    }
  }

  let between = |from: i64, to: i64| -> i64 {
    by_day
      .iter()
      .filter(|(d, _)| (from..to).contains(&(today - **d).num_days()))
      .map(|(_, s)| s)
      .sum()
  };
  let (current_streak, best_streak) = streaks(&by_day, today);
  let days = (0..window.clamp(1, 366))
    .rev()
    .map(|back| {
      let day = today - Duration::days(back);
      DayStats { date: day.to_string(), seconds: by_day.get(&day).copied().unwrap_or(0) }
    })
    .collect();
  let mut instances: Vec<InstanceStats> = by_instance.into_values().collect();
  instances.sort_by(|a, b| b.seconds.cmp(&a.seconds).then(a.instance_id.cmp(&b.instance_id)));
  PlayStats {
    total_seconds: total,
    week_seconds: between(0, 7),
    previous_week_seconds: between(7, 14),
    sessions: sessions.len() as u32,
    crashes,
    average_seconds: total / (sessions.len().max(1) as i64),
    longest_seconds: longest,
    current_streak,
    best_streak,
    days,
    hours,
    weekdays,
    instances,
  }
}

pub fn load(db: &Db, instance_id: Option<&str>, window: i64) -> Result<PlayStats, String> {
  let conn = db.conn.lock().map_err(|e| e.to_string())?;
  let mut stmt = conn
    .prepare(
      "SELECT h.instance_id, h.started_at, h.finished_at, h.success, h.exit_code, i.name
       FROM launch_history h LEFT JOIN instances i ON i.id = h.instance_id
       WHERE h.finished_at IS NOT NULL AND (?1 IS NULL OR h.instance_id = ?1)
       ORDER BY h.id",
    )
    .map_err(|e| e.to_string())?;
  let mut names = HashMap::new();
  let mut sessions = Vec::new();
  let rows = stmt
    .query_map([instance_id], |r| {
      Ok((
        r.get::<_, String>(0)?,
        r.get::<_, String>(1)?,
        r.get::<_, String>(2)?,
        r.get::<_, i64>(3)? != 0,
        r.get::<_, Option<i64>>(4)?,
        r.get::<_, Option<String>>(5)?,
      ))
    })
    .map_err(|e| e.to_string())?;
  for row in rows {
    let (id, start, end, success, exit_code, name) = row.map_err(|e| e.to_string())?;
    let parse = |s: &str| DateTime::parse_from_rfc3339(s).map(|d| d.with_timezone(&Utc));
    let (Ok(start), Ok(end)) = (parse(&start), parse(&end)) else { continue };
    // Sin código de salida y sin éxito: Java ni siquiera arrancó.
    if end < start || (!success && exit_code.is_none() && (end - start).num_seconds() < 2) {
      continue;
    }
    if let Some(name) = name {
      names.insert(id.clone(), name);
    }
    sessions.push(Session { instance_id: id, start, end, success });
  }
  Ok(compute(&sessions, &names, Local::now(), window))
}

#[cfg(test)]
mod tests {
  use super::*;
  use chrono::TimeZone;

  fn at(day: u32, h: u32, m: u32) -> DateTime<Local> {
    Local.with_ymd_and_hms(2026, 6, day, h, m, 0).unwrap()
  }

  fn session(id: &str, start: DateTime<Local>, minutes: i64, success: bool) -> Session {
    Session {
      instance_id: id.into(),
      start: start.with_timezone(&Utc),
      end: (start + Duration::minutes(minutes)).with_timezone(&Utc),
      success,
    }
  }

  #[test]
  fn midnight_sessions_are_split() {
    let parts = split_by_hour(at(10, 23, 30), at(11, 1, 15));
    assert_eq!(
      parts,
      [
        (at(10, 0, 0).date_naive(), 23, 1800),
        (at(11, 0, 0).date_naive(), 0, 3600),
        (at(11, 0, 0).date_naive(), 1, 900),
      ]
    );
  }

  #[test]
  fn totals_and_ranking() {
    let list = [
      session("a", at(20, 10, 0), 60, true),
      session("b", at(20, 15, 0), 90, false),
      session("a", at(12, 10, 0), 15, true),
    ];
    let names = HashMap::from([("a".to_string(), "Survival".to_string())]);
    let s = compute(&list, &names, at(20, 22, 0), 30);
    assert_eq!((s.total_seconds, s.sessions, s.crashes), (165 * 60, 3, 1));
    assert_eq!((s.week_seconds, s.previous_week_seconds), (150 * 60, 15 * 60));
    assert_eq!(s.longest_seconds, 5400);
    assert_eq!(s.instances[0].instance_id, "b");
    assert_eq!(s.instances[1].name.as_deref(), Some("Survival"));
    assert_eq!(s.days.len(), 30);
    assert_eq!(s.days.last().unwrap(), &DayStats { date: "2026-06-20".into(), seconds: 9000 });
    assert_eq!(s.hours.iter().sum::<i64>(), s.total_seconds);
    assert_eq!(s.weekdays.iter().sum::<i64>(), s.total_seconds);
  }

  #[test]
  fn streak_survives_until_tomorrow() {
    let list: Vec<Session> = [1, 2, 3, 10, 11].iter().map(|d| session("a", at(*d, 10, 0), 5, true)).collect();
    let streak = |day| {
      let s = compute(&list, &HashMap::new(), at(day, 12, 0), 7);
      (s.current_streak, s.best_streak)
    };
    assert_eq!(streak(11), (2, 3));
    assert_eq!(streak(12), (2, 3));
    assert_eq!(streak(13), (0, 3));
  }

  #[test]
  fn empty_history() {
    let s = compute(&[], &HashMap::new(), at(1, 1, 0), 7);
    assert_eq!((s.total_seconds, s.average_seconds, s.best_streak), (0, 0, 0));
    assert_eq!(s.days.len(), 7);
  }
}
