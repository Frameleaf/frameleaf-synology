'use strict';
// Original Synology DSM UI helpers matching Frameleaf Manager 1.4.0 HTTP API contracts.
window.FrameleafManagerHelpers = (() => {
  const CONTAINERS = [
    { id: 'frameleaf-server', label: 'Frameleaf server', restart: 'Photos pause for about a minute.' },
    { id: 'frameleaf-machine-learning', label: 'Machine learning', restart: 'Faces and smart search pause while it restarts.' },
    { id: 'database', label: 'Database', restart: 'Frameleaf stops until the database is back, usually under a minute.' },
  ];
  const GROUPS = {
    general: 'General', logs: 'Logs', speed: 'Speed and limits', folders: 'Folders and imports', icloud: 'iCloud',
    photos: 'Photos and videos', network: 'Network', monitoring: 'Monitoring', recovery: 'Recovery', models: 'Models', hardware: 'Graphics card',
  };
  const ZONES = ['America/Edmonton', 'America/Toronto', 'America/Vancouver', 'America/New_York', 'Europe/London', 'Europe/Berlin', 'Australia/Sydney', 'UTC'];
  const ALL = ['frameleaf-server', 'frameleaf-machine-learning', 'database'];
  const SERVER = ['frameleaf-server'];
  const ML = ['frameleaf-machine-learning'];

  const CATALOG = [
    { name: 'TZ', label: 'Time zone', group: 'general', in: ALL, type: 'choice', options: ZONES, default: 'Set at setup', about: 'Dates in logs and the overnight schedule follow this.' },
    { name: 'FRAMELEAF_LOG_LEVEL', legacy: 'IMMICH_LOG_LEVEL', label: 'How much goes in the log', group: 'logs', in: [...SERVER, ...ML], type: 'choice', options: ['verbose', 'debug', 'log', 'warn', 'error', 'fatal'], default: 'log', about: 'Turn up to debug when support asks; turn back down after, it fills the log quickly.' },
    { name: 'FRAMELEAF_LOG_FORMAT', legacy: 'IMMICH_LOG_FORMAT', label: 'Log format', group: 'logs', in: SERVER, type: 'choice', options: ['console', 'json'], default: 'console', about: 'JSON is for log collectors such as Loki or Graylog.' },
    { name: 'FRAMELEAF_LOG_REQUESTS', label: 'Log every request', group: 'logs', in: SERVER, type: 'switch', default: 'true', about: 'Off moves request lines to debug. Server errors are always logged.' },
    { name: 'FRAMELEAF_LOG_RETENTION_DAYS', label: 'Keep logs for', group: 'logs', in: SERVER, type: 'number', min: 1, max: 30, suffix: 'days', default: '7', about: 'Between 1 and 30 days.' },
    { name: 'FRAMELEAF_JOB_CAPACITY', label: 'Jobs at once', group: 'speed', in: SERVER, type: 'number', min: 1, max: 32, default: 'Automatic', about: 'How many background jobs run together, up to 32. Wins over the setting in Frameleaf.' },
    { name: 'FRAMELEAF_SHARP_WORKERS', label: 'Thumbnail workers', group: 'speed', in: SERVER, type: 'number', min: 1, max: 8, default: 'Automatic', about: 'Frameleaf picks 2 to 8 from the cores and memory it has. More makes thumbnails faster on a server with spare cores and memory.' },
    { name: 'FRAMELEAF_SHARP_MAX_BUFFER_BYTES', label: 'Memory for each thumbnail worker', group: 'speed', in: SERVER, type: 'number', min: 64, max: 8192, unit: 1024 ** 2, suffix: 'MB', default: 'Automatic', about: 'Manager sets 3072 MB, or 1024 MB on a server with less than 8 GB. Very large HDR photos need more.' },
    { name: 'FRAMELEAF_SHARP_MAX_PIXELS', label: 'Largest image to open', group: 'speed', in: SERVER, type: 'number', min: 1, max: 1000, unit: 1_000_000, suffix: 'megapixels', default: '200', about: 'Panoramas and scans over this are skipped instead of using all the memory.' },
    { name: 'FRAMELEAF_IMPORT_ROOTS', label: 'Folders imports can read', group: 'folders', in: SERVER, type: 'folders', placeholder: '/imports/takeout', default: 'None', about: 'Google Photos, iCloud and other imports from a folder on this server look here. Folders below marked “Imports” are added for you.' },
    { name: 'FRAMELEAF_RECOVERY_ROOTS', label: 'Folders to recover missing files from', group: 'folders', in: SERVER, type: 'folders', placeholder: '/old-library', default: 'None', about: 'Library care looks here for a good copy of a file that went missing or was damaged. Separate folders with a semicolon.' },
    { name: 'FRAMELEAF_ICLOUD_STAGING_PATH', legacy: 'IMMICH_ICLOUD_STAGING_PATH', label: 'iCloud download folder', group: 'icloud', in: SERVER, type: 'text', default: 'With your photos', about: 'Where iCloud files wait before they join the library. A fast drive helps.' },
    { name: 'FRAMELEAF_ICLOUD_MAX_CONCURRENCY', legacy: 'IMMICH_ICLOUD_MAX_CONCURRENCY', label: 'iCloud downloads at once', group: 'icloud', in: SERVER, type: 'number', min: 1, max: 100, default: '100', about: 'The most for all iCloud connections together. Connections start at 10 each, and one set higher than this can’t be saved.' },
    { name: 'FRAMELEAF_ICLOUD_MAX_STAGING_BYTES', legacy: 'IMMICH_ICLOUD_MAX_STAGING_BYTES', label: 'iCloud download space', group: 'icloud', in: SERVER, type: 'number', min: 1, max: 4096, unit: 1024 ** 3, suffix: 'GB', default: '100', about: 'Downloads wait when this much is waiting to join the library.' },
    { name: 'FRAMELEAF_ICLOUD_FREE_SPACE_BYTES', legacy: 'IMMICH_ICLOUD_FREE_SPACE_BYTES', label: 'Space iCloud always leaves free', group: 'icloud', in: SERVER, type: 'number', min: 1, max: 4096, unit: 1024 ** 3, suffix: 'GB', default: '1', about: 'Downloads wait when the drive has less than this left.' },
    { name: 'FRAMELEAF_PROCESS_INVALID_IMAGES', legacy: 'IMMICH_PROCESS_INVALID_IMAGES', label: 'Try damaged images anyway', group: 'photos', in: SERVER, type: 'switch', default: 'false', about: 'Makes thumbnails from images that are partly damaged instead of skipping them.' },
    { name: 'FRAMELEAF_MEDIA_VALIDATION_TIMEOUT_MS', legacy: 'IMMICH_MEDIA_VALIDATION_TIMEOUT_MS', label: 'Time to check a file', group: 'photos', in: SERVER, type: 'number', min: 10, max: 3600, unit: 1000, suffix: 'seconds', default: '120', about: 'How long a check may go without making progress. Raise it for a drive that is slow to respond.' },
    { name: 'FRAMELEAF_RAW_RENDER_TIMEOUT_MS', label: 'Time to open a RAW photo', group: 'photos', in: SERVER, type: 'number', min: 10, max: 3600, unit: 1000, suffix: 'seconds', default: '120', about: 'Raise it for very large RAW files on a slow server.' },
    { name: 'FRAMELEAF_TRUSTED_PROXIES', legacy: 'IMMICH_TRUSTED_PROXIES', label: 'Reverse proxies to trust', group: 'network', in: SERVER, type: 'text', placeholder: '172.18.0.0/16', default: 'Private networks', about: 'Addresses of Nginx Proxy Manager, Caddy or Traefik, separated by commas.' },
    { name: 'FRAMELEAF_BASE_PATH', label: 'Address path behind a proxy', group: 'network', in: SERVER, type: 'text', placeholder: '/frameleaf', default: 'None', about: 'Only for a reverse proxy that serves Frameleaf under a path, such as example.com/frameleaf. Starts with a slash, no slash at the end.' },
    { name: 'FRAMELEAF_TRUSTED_LAN_CIDRS', label: 'Extra home networks', group: 'network', in: SERVER, type: 'text', placeholder: '100.64.0.0/10', default: 'None', about: 'Networks that count as at home besides private addresses, which always do. Separated by commas.' },
    { name: 'FRAMELEAF_LOCAL_URL', label: 'Address at home', group: 'network', in: SERVER, type: 'text', placeholder: 'http://192.168.1.10:2283', default: 'None', about: 'This server’s address on your home network, offered to people using remote access while they’re at home.' },
    { name: 'FRAMELEAF_METRICS_ENABLED', label: 'Prometheus metrics', group: 'monitoring', in: SERVER, type: 'switch', default: 'false', about: 'For Grafana and other dashboards.' },
    { name: 'FRAMELEAF_METRICS_PORT', label: 'Metrics port', group: 'monitoring', in: SERVER, type: 'number', min: 1, max: 65534, default: '8081', about: 'Inside the container. Only used while metrics are on.' },
    { name: 'FRAMELEAF_SHUTDOWN_GRACE_SECONDS', label: 'Time to finish work when stopping', group: 'recovery', in: SERVER, type: 'number', min: 1, max: 54, suffix: 'seconds', default: '5', about: 'How long running jobs get to finish. Must be less than “Stop no later than”.' },
    { name: 'FRAMELEAF_SHUTDOWN_DEADLINE_SECONDS', label: 'Stop no later than', group: 'recovery', in: SERVER, type: 'number', min: 2, max: 55, suffix: 'seconds', default: '9', about: 'Whatever is still running then is stopped. Docker ends the container after 60 seconds.' },
    { name: 'FRAMELEAF_CLOUD_BACKUP_JXL', label: 'Smaller JPEGs in Cloud Backup', group: 'photos', in: SERVER, type: 'switch', default: 'false', about: 'Stores JPEGs about a fifth smaller, each checked to turn back into the exact original. Changing this sends your JPEGs again.' },
    { name: 'FRAMELEAF_IGNORE_MOUNT_CHECK_ERRORS', legacy: 'IMMICH_IGNORE_MOUNT_CHECK_ERRORS', label: 'Start even if folders look wrong', group: 'recovery', in: SERVER, type: 'switch', default: 'false', warn: 'Only while recovering a library. Frameleaf could start without your photos and think they were deleted.', about: 'Skips the check that your photo folders are there.' },
    { name: 'MACHINE_LEARNING_MODEL_TTL', label: 'Unload models after', group: 'models', in: ML, type: 'number', min: 0, max: 86400, suffix: 'seconds idle', default: '300', about: '0 keeps them loaded. Higher is faster, but keeps the memory in use.' },
    { name: 'MACHINE_LEARNING_MODEL_CACHE_MAX_ENTRIES', label: 'Models kept loaded', group: 'models', in: ML, type: 'number', min: 1, max: 128, default: '32', about: 'Lower it on a server with little memory.' },
    { name: 'MACHINE_LEARNING_WORKERS', label: 'Workers', group: 'speed', in: ML, type: 'number', min: 1, max: 8, default: '1', about: 'More than 1 keeps another copy of the models in memory.' },
    { name: 'MACHINE_LEARNING_REQUEST_THREADS', label: 'Requests at once', group: 'speed', in: ML, type: 'number', min: 1, max: 64, default: 'Number of cores', about: '' },
    { name: 'MACHINE_LEARNING_MODEL_INTRA_OP_THREADS', label: 'Threads per model', group: 'speed', in: ML, type: 'number', min: 0, max: 64, default: '0 (automatic)', about: '' },
    { name: 'MACHINE_LEARNING_TRANSCRIPTION_MAX_MEMORY_MB', label: 'Memory for video speech', group: 'speed', in: ML, type: 'number', min: 256, max: 65536, suffix: 'MB', default: '1536', about: 'Speech to text for video search.' },
    { name: 'MACHINE_LEARNING_TRANSCRIPTION_MODEL', label: 'Speech to text model', group: 'models', in: ML, type: 'choice', options: ['whisper-small', 'whisper-large-v3-turbo'], default: 'Automatic', about: 'For Studio captions. Automatic uses the large one on an NVIDIA card and the small one otherwise.' },
    { name: 'MACHINE_LEARNING_DEVICE_IDS', label: 'Graphics cards to use', group: 'hardware', in: ML, type: 'text', placeholder: '0,1', default: '0', about: 'Card numbers, separated by commas. Each worker uses one card, so raise Workers to match.' },
    { name: 'MACHINE_LEARNING_OPENVINO_DEVICE', label: 'Intel device to use', group: 'hardware', in: ML, type: 'choice', options: ['AUTO', 'NPU', 'GPU', 'CPU'], default: 'AUTO', about: 'AUTO uses an Intel NPU when there is one, then Intel graphics, then the processor.' },
    { name: 'MACHINE_LEARNING_OPENVINO_PRECISION', label: 'Intel graphics precision', group: 'hardware', in: ML, type: 'choice', options: ['FP32', 'FP16'], default: 'FP32', about: 'FP16 is faster on Intel graphics, very slightly less exact.' },
    { name: 'MACHINE_LEARNING_ROCM_PRECISION', label: 'AMD graphics precision', group: 'hardware', in: ML, type: 'choice', options: ['FP32', 'FP16'], default: 'FP32', about: 'FP16 is faster on AMD graphics, very slightly less exact.' },
    { name: 'MACHINE_LEARNING_SEMANTIC_MASK_DEVICE', label: 'Run Studio masks on', group: 'hardware', in: ML, type: 'choice', options: ['cpu', 'cuda', 'auto'], default: 'cpu', about: 'cuda needs an NVIDIA card.' },
    { name: 'MACHINE_LEARNING_MODEL_DOWNLOADS', label: 'Download models when needed', group: 'models', in: ML, type: 'switch', default: 'true', about: 'Off only if models are already in the model folder.' },
  ];
  const BY_NAME = new Map(CATALOG.map(entry => [entry.name, entry]));
  const BY_LEGACY = new Map(CATALOG.filter(entry => entry.legacy).map(entry => [entry.legacy, entry]));

  const ON_ANOTHER_PAGE = [
    { names: ['UPLOAD_LOCATION', 'THUMB_LOCATION', 'ENCODED_VIDEO_LOCATION', 'PROFILE_LOCATION', 'BACKUP_LOCATION'], label: 'Where photos and videos are kept', about: 'Manager moves the files and checks them, so nothing is left behind.', page: 'Storage', in: 'frameleaf-server' },
    { names: ['DB_DATA_LOCATION'], label: 'Where the database is kept', about: 'Manager moves the database with Frameleaf stopped.', page: 'Storage', in: 'database' },
    { names: ['FRAMELEAF_PORT', 'IMMICH_PORT'], label: 'Port', about: 'The port Frameleaf answers on.', page: 'Settings', in: 'frameleaf-server' },
    { names: ['FRAMELEAF_VERSION', 'IMMICH_VERSION'], label: 'Version', about: 'Which release this server runs.', page: 'Updates', in: 'frameleaf-server' },
  ];

  const RESERVED = /^(DB_|POSTGRES_|FRAMELEAF_MANAGER_|IMMICH_CONFIG_FILE$|IMMICH_MEDIA_LOCATION$|FRAMELEAF_CONFIG_FILE$|FRAMELEAF_MEDIA_LOCATION$)/;
  const MANAGED_ENVIRONMENT = {
    'frameleaf-server': [
      ['DB_HOSTNAME', 'database', 'Manager connects Frameleaf to its database.'],
      ['DB_PORT', '5432', ''],
      ['DB_USERNAME', 'frameleaf', ''],
      ['DB_DATABASE_NAME', 'frameleaf', ''],
      ['DB_PASSWORD_FILE', '/run/frameleaf/database-password', 'The password stays in a file only the containers can read.'],
      ['FRAMELEAF_CONFIG_FILE', '/run/frameleaf/settings.json', ''],
      ['FRAMELEAF_MANAGER_URL', 'This Manager', 'How Frameleaf reaches Manager.'],
      ['FRAMELEAF_MANAGER_TOKEN_FILE', '/run/frameleaf/manager-token', ''],
    ],
    'frameleaf-machine-learning': [],
    database: [
      ['POSTGRES_USER', 'frameleaf', ''],
      ['POSTGRES_DB', 'frameleaf', ''],
      ['POSTGRES_PASSWORD_FILE', '/run/frameleaf/database-password', ''],
      ['POSTGRES_INITDB_ARGS', '--data-checksums', 'Damage in the database is caught early.'],
    ],
  };

  const ENV_WHY = {
    DB_HOSTNAME: ['Manager connects Frameleaf to its database.'],
    DB_PORT: ['Manager connects Frameleaf to its database.'],
    DB_USERNAME: ['Manager connects Frameleaf to its database.'],
    DB_DATABASE_NAME: ['Manager connects Frameleaf to its database.'],
    DB_PASSWORD_FILE: ['The password stays in a file only the containers can read.'],
    POSTGRES_USER: ['Manager connects Frameleaf to its database.'],
    POSTGRES_DB: ['Manager connects Frameleaf to its database.'],
    POSTGRES_PASSWORD_FILE: ['The password stays in a file only the containers can read.'],
    POSTGRES_INITDB_ARGS: ['Damage in the database is caught early.'],
    FRAMELEAF_MANAGER_URL: ['How Frameleaf reaches Manager.'],
    FRAMELEAF_MANAGER_TOKEN_FILE: ['How Frameleaf reaches Manager.'],
    FRAMELEAF_MANAGER_ML_ENABLED: ['Whether machine learning was on when the library was set up.'],
    FRAMELEAF_CONFIG_FILE: ['Frameleaf’s settings, in a file Manager writes.'],
    FRAMELEAF_MEDIA_LOCATION: ['Where photos and videos are inside the container.', { page: 'Storage' }],
    FRAMELEAF_LOG_LEVEL: ['Chosen at setup.', { override: 'FRAMELEAF_LOG_LEVEL' }],
    IMMICH_CONFIG_FILE: ['Frameleaf’s settings, in a file Manager writes.'],
    IMMICH_MEDIA_LOCATION: ['Where photos and videos are inside the container.', { page: 'Storage' }],
    FRAMELEAF_SHARP_MAX_BUFFER_BYTES: ['Sized for this server’s memory.', { override: 'FRAMELEAF_SHARP_MAX_BUFFER_BYTES' }],
    TZ: ['Chosen at setup.', { override: 'TZ' }],
    IMMICH_LOG_LEVEL: ['Chosen at setup.', { override: 'FRAMELEAF_LOG_LEVEL' }],
  };

  const PURPOSE_VARIABLE = { imports: ['FRAMELEAF_IMPORT_ROOTS', ','], recovery: ['FRAMELEAF_RECOVERY_ROOTS', ';'] };
  const PURPOSES = { library: 'Show in the library', imports: 'Imports', recovery: 'Recovering missing files', other: 'Something else' };

  const labelled = (entry, separator) => separator === ';' && entry.includes('=');
  function rootPath(entry, separator) {
    const parts = [];
    const raw = labelled(entry, separator) ? entry.slice(entry.indexOf('=') + 1) : entry;
    for (const part of raw.trim().split('/')) {
      if (part === '..') parts.pop();
      else if (part && part !== '.') parts.push(part);
    }
    return `/${parts.join('/')}`;
  }

  function distance(a, b) {
    const row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      let prev = row[0];
      row[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const next = row[j];
        row[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, row[j], row[j - 1]);
        prev = next;
      }
    }
    return row[b.length];
  }
  function closest(name, container) {
    let best = null;
    for (const entry of CATALOG.filter(e => e.in.includes(container))) {
      const d = distance(name, entry.name);
      if (d <= 3 && (!best || d < best.d)) best = { d, entry };
    }
    return best?.entry ?? null;
  }

  function nameStatus(name, container) {
    if (!name) return { status: 'empty', message: 'Give the variable a name.' };
    if (!/^[A-Z][A-Z0-9_]*$/.test(name)) return { status: 'invalid', message: 'Capital letters, numbers and _ only, starting with a letter.' };
    const other = ON_ANOTHER_PAGE.find(({ names }) => names.includes(name));
    if (other) return { status: 'elsewhere', page: other.page, message: `${other.label}: change this on its own page. ${name} does nothing inside a container.` };
    if (RESERVED.test(name)) return { status: 'reserved', message: `Manager sets ${name} itself, so the stack keeps working after updates.` };
    const known = BY_NAME.get(name);
    if (known) {
      if (known.in.includes(container)) return { status: 'known', entry: known };
      const where = CONTAINERS.find(c => c.id === known.in[0])?.label ?? known.in[0];
      return { status: 'elsewhere', entry: known, message: `${name} is for ${where}. Nothing reads it here.` };
    }
    const renamed = BY_LEGACY.get(name);
    if (renamed) return { status: 'legacy', entry: renamed, message: `Frameleaf now reads ${renamed.name}. Frameleaf no longer starts with the old name, so Manager passes it under the new one.` };
    if (name.startsWith('IMMICH_')) {
      const current = `FRAMELEAF_${name.slice('IMMICH_'.length)}`;
      return {
        status: 'unknown',
        message: RESERVED.test(current)
          ? `Frameleaf no longer starts with the old name, and Manager sets ${current} itself, so this line is left out.`
          : `Frameleaf no longer starts with the old name, so Manager passes it as ${current}. Manager doesn’t know that name, so it can’t check it.`,
      };
    }
    const near = closest(name, container);
    if (near) return { status: 'unknown', suggestion: near, message: `Manager doesn’t know ${name}. Did you mean ${near.name}?` };
    return { status: 'unknown', message: `Manager doesn’t know ${name}, so it can’t check it. It’s passed to the container as it is.` };
  }

  function valueIssue(name, value, environment = []) {
    const entry = BY_NAME.get(name);
    if (String(value ?? '').length > 4096) return 'Too long.';
    if (!entry) return null;
    const str = String(value ?? '');
    if (entry.type === 'number') {
      if (!/^\d+(\.\d+)?$/.test(str)) return 'A number.';
      const shown = Number(str) / (entry.unit ?? 1);
      if (shown < entry.min || shown > entry.max) return `Between ${entry.min} and ${entry.max}${entry.suffix ? ` ${entry.suffix}` : ''}.`;
      if (!name.startsWith('FRAMELEAF_SHUTDOWN_') && !Number.isInteger(Number(str))) return 'A whole number.';
    }
    if (name === 'FRAMELEAF_SHUTDOWN_GRACE_SECONDS' || name === 'FRAMELEAF_SHUTDOWN_DEADLINE_SECONDS') {
      const seconds = other => Number(other === name ? str : (environment.find(([n]) => n === other)?.[1] ?? BY_NAME.get(other).default));
      const grace = seconds('FRAMELEAF_SHUTDOWN_GRACE_SECONDS');
      const deadline = seconds('FRAMELEAF_SHUTDOWN_DEADLINE_SECONDS');
      if (grace >= deadline) {
        return name === 'FRAMELEAF_SHUTDOWN_GRACE_SECONDS'
          ? `Less than “Stop no later than”, which is ${deadline} seconds. Raise that first.`
          : `More than “Time to finish work when stopping”, which is ${grace} seconds.`;
      }
    }
    if (name === 'FRAMELEAF_LOCAL_URL' && !(/^https?:\/\/[^\s/]/.test(str) && URL.canParse(str))) {
      return 'An address such as http://192.168.1.10:2283.';
    }
    if (name === 'FRAMELEAF_RECOVERY_ROOTS') {
      const entries = str.split(/[;\n]/).filter(e => e.trim());
      const roots = entries.map(e => e.slice(e.indexOf('=') + 1).trim());
      if (roots.some(r => /,\s*\//.test(r))) return 'Separate folders with a semicolon (;).';
      if (roots.some(r => !r.startsWith('/'))) return 'Folders inside the container, such as /old-library.';
      const paths = entries.map(e => rootPath(e, ';'));
      if (paths.includes('/')) return 'A folder, not the whole container (/).';
      const twice = paths.find((p, i) => paths.indexOf(p) !== i);
      if (twice) return `${twice} is listed twice.`;
    } else if (entry.type === 'folders' && str && str.split(',').some(p => !p.trim().startsWith('/'))) {
      return 'Folders inside the container, such as /imports/takeout.';
    }
    return null;
  }

  function mountIssue({ source, target }, others = []) {
    if (!source || !source.startsWith('/')) return 'Choose a folder on this server.';
    if (!target || !target.startsWith('/') || target === '/') return 'Container path must start with / (for example /external/photos).';
    if (['/data', '/var/lib/postgresql', '/run/frameleaf'].some(r => target === r || target.startsWith(`${r}/`))) {
      return `${target} is reserved by Frameleaf Manager.`;
    }
    if (others.some(m => m.target === target)) return `${target} is already mounted.`;
    return null;
  }

  function fromApi(override) {
    const env = Object.entries(override?.environment ?? {});
    const mounts = (override?.mounts ?? []).map(m => {
      const purpose = Object.entries(PURPOSE_VARIABLE).find(([, [variable, sep]]) =>
        (override?.environment?.[variable] ?? '').split(sep).some(entry => entry.trim() && rootPath(entry, sep) === rootPath(m.target, sep)),
      )?.[0];
      return { source: m.source, target: m.target, readOnly: !!m.readOnly, purpose: purpose ?? 'library' };
    });
    const environment = env
      .map(([name, value]) => {
        const found = Object.entries(PURPOSE_VARIABLE).find(([, [variable]]) => variable === name);
        if (!found) return [name, String(value)];
        const [p, [, sep]] = found;
        return [
          name,
          String(value)
            .split(sep)
            .filter(entry => entry && (labelled(entry, sep) || !mounts.some(m => m.purpose === p && rootPath(m.target, sep) === rootPath(entry, sep))))
            .join(sep),
        ];
      })
      .filter(([name, value]) => value !== '' || !Object.values(PURPOSE_VARIABLE).some(([variable]) => variable === name));
    return { environment, mounts, memory: override?.memory ?? '', cpus: override?.cpus ? String(override.cpus) : '' };
  }

  function effectiveEnvironment(draft) {
    let environment = [...draft.environment];
    for (const [purpose, [variable, separator]] of Object.entries(PURPOSE_VARIABLE)) {
      const targets = draft.mounts.filter(m => m.purpose === purpose).map(m => m.target);
      if (!targets.length) continue;
      const own = environment.find(([name]) => name === variable)?.[1];
      const typed = own ? own.split(separator).filter(entry => entry.trim()) : [];
      const paths = typed.map(entry => rootPath(entry, separator));
      const roots = [...new Set([...typed, ...targets.filter(target => !paths.includes(rootPath(target, separator)))])].join(separator);
      environment = [...environment.filter(([name]) => name !== variable), [variable, roots]];
    }
    return environment;
  }

  function toApi(draft) {
    const out = {};
    const env = effectiveEnvironment(draft).filter(([k, v]) => k && v !== '');
    if (env.length) out.environment = Object.fromEntries(env);
    if (draft.mounts.length) out.mounts = draft.mounts.map(({ source, target, readOnly }) => ({ source, target, readOnly: !!readOnly }));
    if (draft.memory && draft.memory.trim()) out.memory = draft.memory.trim();
    if (draft.cpus && Number(draft.cpus) > 0) out.cpus = Number(draft.cpus);
    return out;
  }

  function hostOf(host) {
    if (!host?.processors || !host?.memory) return null;
    const gpu = host.acceleration === 'openvino' ? 'intel' : host.acceleration === 'cuda' ? 'nvidia' : null;
    return { cores: host.processors, memoryGb: Math.round(host.memory / 1024 ** 3), gpu };
  }

  function suggestionsFor(host, container) {
    if (!host) return [];
    const list = [];
    const add = (name, shown, reason) => {
      const entry = BY_NAME.get(name);
      if (!entry || !entry.in.includes(container) || String(shown) === entry.default) return;
      list.push({ name, shown: String(shown), value: String(entry.unit ? Number(shown) * entry.unit : shown), reason });
    };
    if (host.memoryGb <= 8) {
      add('FRAMELEAF_SHARP_MAX_PIXELS', 100, `${host.memoryGb} GB of memory: very large panoramas could use all of it.`);
      add('MACHINE_LEARNING_MODEL_CACHE_MAX_ENTRIES', 8, `${host.memoryGb} GB of memory: keep fewer models loaded at once.`);
    }
    if (host.gpu === 'intel') add('MACHINE_LEARNING_OPENVINO_PRECISION', 'FP16', 'Intel graphics detected: FP16 is faster.');
    if (host.gpu === 'nvidia') add('MACHINE_LEARNING_SEMANTIC_MASK_DEVICE', 'cuda', 'NVIDIA graphics card detected: Studio masks run faster on the GPU.');
    return list;
  }

  function managerView(stackService, savedDraft, containerId) {
    const customNames = new Set((savedDraft?.environment ?? []).map(([n]) => n));
    if (!stackService?.environment) {
      return (MANAGED_ENVIRONMENT[containerId] ?? []).map(([name, value, why]) => ({ name, value, why, change: null }));
    }
    const entries = Array.isArray(stackService.environment)
      ? stackService.environment.map(line => { const i = line.indexOf('='); return i === -1 ? [line, ''] : [line.slice(0, i), line.slice(i + 1)]; })
      : Object.entries(stackService.environment);
    return entries
      .filter(([name]) => !customNames.has(name))
      .map(([name, value]) => {
        const info = ENV_WHY[name] ?? [''];
        return { name, value: String(value ?? ''), why: info[0], change: info[1] ?? null };
      });
  }

  // FL-2028: Server Backup integrity checks
  const unsoundBackups = outcome =>
    !!outcome && (outcome.missing > 0 || outcome.damaged > 0 || outcome.unsafe > 0 || outcome.lost > 0 || !!outcome.unopened || outcome.snapshots === 0);
  const standingCheck = check => (check?.state === 'done' ? check : (check?.complete ?? null));
  const checkNeedsLook = check => !!check?.found || unsoundBackups(standingCheck(check)?.outcome);

  function checkFindings(outcome) {
    const { snapshots = 0, missing = 0, damaged = 0, unsafe = 0, lost = 0, unopened } = outcome || {};
    if (unopened === 'damaged') return 'The stored data that opens your backups is damaged.';
    if (unopened || snapshots + damaged === 0) return 'Your backups are no longer in storage.';
    const count = (many, one, more) => (many === 1 ? `1 ${one}` : `${many.toLocaleString()} ${more}`);
    const found = [
      lost ? `${count(lost, 'backup is', 'backups are')} no longer in storage` : '',
      damaged ? `${damaged} of ${count(snapshots + damaged, 'backup', 'backups')} can’t be opened` : '',
      missing ? `${count(missing, 'stored piece is', 'stored pieces are')} missing` : '',
      unsafe ? 'some stored data is damaged' : '',
    ].filter(Boolean);
    const sentence = found.length > 1 ? `${found.slice(0, -1).join(', ')} and ${found.at(-1)}` : (found[0] ?? '');
    return sentence ? `${sentence.slice(0, 1).toUpperCase()}${sentence.slice(1)}.` : '';
  }

  const outOfReach = error =>
    ['cloud_unreachable', 'cloud_lease_held'].includes(error ?? '') || !!error?.startsWith('The storage provider could not be reached');

  function checkRow(check, problem, when) {
    const weekly = 'Checked every week, after Sunday’s backup.';
    const unharmed = 'The files on this server aren’t affected.';
    const again = 'Back up now to make a complete new backup, then check again.';
    if (!check) return { tone: 'good', title: 'Not checked yet', detail: `Manager looks for anything missing or damaged in your backups. ${weekly}` };
    if (check.found) return { tone: 'warning', title: 'Some backups may not restore fully', detail: `The last check ended early, after it found damaged stored data. ${unharmed} ${again}` };
    const outcome = standingCheck(check)?.outcome;
    if (unsoundBackups(outcome)) {
      const { snapshots, damaged, missing, newest, unopened } = outcome;
      if (unopened || snapshots + damaged === 0) {
        return {
          tone: 'warning',
          title: 'Your backups can’t be restored',
          detail: `${checkFindings(outcome)} ${unharmed} ${unopened === 'damaged' ? 'New backups can’t be stored there either.' : 'Back up now to store them again, then check again.'}`,
        };
      }
      if (newest) {
        return {
          tone: 'warning',
          title: 'Some older backups may not restore fully',
          detail: `Your newest backup is complete. ${checkFindings(outcome)}${damaged || missing ? ' Older backups aren’t cleared out meanwhile.' : ''}`,
        };
      }
      return { tone: 'warning', title: 'Some backups may not restore fully', detail: `${checkFindings(outcome)} ${unharmed} ${again}` };
    }
    if (check.state === 'stopped') return { tone: 'good', title: 'The last check was stopped', detail: weekly };
    if (check.state === 'failed') {
      return {
        tone: 'warning',
        title: 'The last check didn’t finish',
        detail: `${problem(check.error ?? 'Something went wrong.')}${outOfReach(check.error) ? ' Your backups aren’t affected.' : ''}`,
      };
    }
    return {
      tone: 'good',
      title: outcome.snapshots === 1 ? 'Your backup is complete' : `All ${outcome.snapshots} backups are complete`,
      detail: `Nothing is missing${outcome.packsRead ? ', and a sample was read back' : ''}. Checked ${when(check.at)}. ${weekly}`,
    };
  }

  // FL-2152: Failed/cancelled thumbnail move eligible to retry starting fresh
  const freshRetryable = op =>
    op?.kind === 'move-thumbnails' &&
    !!op.thumbnailMove &&
    !op.thumbnailMove.fresh &&
    ((['failed', 'interrupted'].includes(op.state) && !!op.canCancel) ||
      (op.state === 'complete' && op.error === 'media_move_cancelled_original_retained'));

  // FL-973: Post-update library check summary
  function libraryCheckSummary(findings) {
    const list = Array.isArray(findings) ? findings : [];
    const where = f => `“${f.name ?? f.path ?? 'a library folder'}”`;
    const folder = f => (f.path ? `“${f.path}”${f.name ? ` in “${f.name}”` : ''}` : where(f));
    const missing = list.filter(f => f.kind === 'missing_root' || f.kind === 'offline_root');
    const parts = [];
    for (const f of list) {
      if (f.kind === 'missing_assets' && f.count) parts.push(`${Number(f.count).toLocaleString()} ${f.count === 1 ? 'photo isn’t' : 'photos aren’t'} showing`);
      else if (f.kind === 'missing_root' || f.kind === 'offline_root') parts.push(`${where(f)} can’t be reached`);
      else if (f.kind === 'emptied_folder') parts.push(`${folder(f)} looks empty`);
      else if (f.message) parts.push(f.message);
    }
    if (!parts.length) parts.push('the library isn’t as it was before the update');
    const text = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0];
    const sentence = `${text[0].toUpperCase()}${text.slice(1)}.`;
    return missing.length ? `${sentence} Check that the drive is connected first: often that’s all it is.` : sentence;
  }

  const FINISHED_REGEN = new Set(['completed', 'completed_with_errors', 'cancelled']);
  function regenerationPresentation(status) {
    if (!status) return null;
    const labels = {
      pending_first_setup: 'Waiting for first setup prerequisites',
      running: 'Regenerating your imported library',
      waiting: 'Regeneration queued',
      retrying: 'Regeneration retrying',
      delayed: 'Regeneration waiting to retry',
      paused: 'Regeneration paused',
      blocked: 'Regeneration waiting for prerequisites',
      unavailable: 'Waiting for a processing worker',
      needs_attention: 'Regeneration needs attention',
      completed: 'Regeneration complete',
      completed_with_errors: 'Regeneration finished with errors',
      cancelled: 'Regeneration cancelled',
    };
    const total = Number(status.total || 0);
    return {
      label: labels[status.state] ?? 'Waiting for regeneration status',
      detail:
        total === 0 && !FINISHED_REGEN.has(status.state)
          ? 'Your photos are in place. Thumbnails, faces and search are rebuilt in the background; counts appear once they are tallied.'
          : `${Number(status.completed || 0).toLocaleString()} of ${total.toLocaleString()} items complete · ${Number(status.failed || 0).toLocaleString()} failed · ${Number(status.blocked || 0).toLocaleString()} blocked · ${Number(status.needsAttention || 0).toLocaleString()} need attention`,
      attention: ['blocked', 'needs_attention', 'completed_with_errors', 'cancelled'].includes(status.state),
    };
  }

  const OPERATION_NAMES = {
    install: 'Installing Frameleaf',
    import: 'Importing library',
    adopt: 'Adding existing Frameleaf server',
    update: 'Updating Frameleaf',
    rollback: 'Going back to previous version',
    restore: 'Restoring database backup',
    backup: 'Creating database checkpoint',
    reconfigure: 'Applying container settings',
    'move-library': 'Moving your library',
    'move-database': 'Moving your database',
    'move-thumbnails': 'Moving your thumbnails',
    'thumbnails-home': 'Putting thumbnails back with your photos',
    start: 'Starting Frameleaf',
    stop: 'Stopping Frameleaf',
    restart: 'Restarting Frameleaf',
  };
  const STEP_LABELS = {
    'move-stop-writers': 'Pause Frameleaf',
    'move-copy': 'Copy files',
    'move-verify': 'Check every file',
    'move-switch': 'Switch to the new folder',
    'move-start': 'Start Frameleaf',
    'thumbs-queue': 'Queue new thumbnails',
    'thumbs-home-switch': 'Switch thumbnails back with photos',
  };
  const READABLE_ERRORS = {
    server_backup_checking: 'A backup check is running. Wait for it to finish, or stop it first.',
    server_backup_busy: 'A backup or restore is already running. Wait for it to finish, or stop it first.',
    server_backup_off: 'Server Backup is off. Turn it on first.',
    server_backup_no_folders: 'Choose at least one folder to protect.',
    server_backup_nothing_stored: 'No backups are stored yet. Run a backup first.',
    cloud_unreachable: 'Frameleaf Cloud could not be reached right now.',
    cloud_lease_held: 'Another backup or restore is currently using this Cloud backup location.',
    thumbnails_already_in_folder: 'Thumbnails are already in this folder.',
    thumbnail_folder_not_empty: 'That folder isn’t empty. Choose an empty folder, or leave “Put thumbnails directly inside this folder” unchecked.',
    media_move_cancelled_original_retained: 'Cancelled safely; your original folder is unchanged.',
    operation_in_progress: 'Another operation is already running. Wait for it to finish first.',
  };
  const readableError = (code, detail = '') => {
    if (!code) return 'Something went wrong.';
    const base = READABLE_ERRORS[code] ?? code.replaceAll('_', ' ');
    return detail && !base.includes(detail) ? `${base} (${detail})` : base;
  };

  function driveFor(folderPath, drives = []) {
    if (!folderPath || !Array.isArray(drives)) return null;
    const matches = drives.filter(d => folderPath === d.path || folderPath.startsWith(`${d.path.replace(/\/$/, '')}/`));
    matches.sort((a, b) => b.path.length - a.path.length);
    return matches[0] ?? null;
  }
  function driveHint(folderPath, drives = []) {
    const drive = driveFor(folderPath, drives);
    if (!drive || drive.speed === 'unknown' || drive.freeBytes == null) return null;
    const gb = drive.freeBytes >= 1024 ** 4 ? `${(drive.freeBytes / 1024 ** 4).toFixed(1)} TB` : `${Math.round(drive.freeBytes / 1024 ** 3)} GB`;
    return { speed: drive.speed, text: `${drive.label} · ${gb} free` };
  }

  return {
    CONTAINERS, GROUPS, CATALOG, ON_ANOTHER_PAGE, RESERVED, MANAGED_ENVIRONMENT, PURPOSE_VARIABLE, PURPOSES,
    catalogEntry: name => BY_NAME.get(name),
    nameStatus, valueIssue, mountIssue, fromApi, effectiveEnvironment, toApi, hostOf, suggestionsFor, managerView,
    unsoundBackups, checkNeedsLook, checkFindings, checkRow, freshRetryable, libraryCheckSummary, regenerationPresentation,
    OPERATION_NAMES, STEP_LABELS, readableError, driveFor, driveHint,
  };
})();
