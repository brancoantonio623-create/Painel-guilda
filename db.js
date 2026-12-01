const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const bcrypt = require('bcryptjs');

const dbPath = path.resolve(__dirname, 'guilda.db');
const db = new sqlite3.Database(dbPath);

db.serialize(() => {
    // Membros
    db.run(`CREATE TABLE IF NOT EXISTS membros (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nome TEXT NOT NULL,
        id_jogo TEXT UNIQUE,
        funcao TEXT DEFAULT 'membro',
        status TEXT DEFAULT 'ativo',
        data_entrada DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    // Oficiais (Login)
    db.run(`CREATE TABLE IF NOT EXISTS oficiais (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        login TEXT UNIQUE NOT NULL,
        senha_hash TEXT NOT NULL,
        papel TEXT DEFAULT 'oficial'
    )`);

    // Atividades (GvG, Treino, X1, etc)
    db.run(`CREATE TABLE IF NOT EXISTS atividades (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tipo TEXT NOT NULL,
        data DATE NOT NULL,
        descricao TEXT,
        resultado TEXT,
        criado_por INTEGER,
        FOREIGN KEY(criado_por) REFERENCES oficiais(id)
    )`);

    // Participação (quem foi, o que fez)
    db.run(`CREATE TABLE IF NOT EXISTS participacao (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        atividade_id INTEGER,
        membro_id INTEGER,
        presenca INTEGER DEFAULT 0,
        kills INTEGER DEFAULT 0,
        pontos_ganhos INTEGER DEFAULT 0,
        FOREIGN KEY(atividade_id) REFERENCES atividades(id),
        FOREIGN KEY(membro_id) REFERENCES membros(id)
    )`);

    // Regras de Pontuação Automática
    db.run(`CREATE TABLE IF NOT EXISTS pontuacao_regras (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tipo_atividade TEXT NOT NULL,
        acontecimento TEXT NOT NULL,
        pontos INTEGER NOT NULL
    )`);

    // Avisos
    db.run(`CREATE TABLE IF NOT EXISTS avisos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        texto TEXT NOT NULL,
        data DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    // Seed: Regras Padrão (pode editar depois no painel)
    db.get(`SELECT count(*) as count FROM pontuacao_regras`, (err, row) => {
        if (row.count === 0) {
            const regras = [
                ['gvg', 'presenca', 10], ['gvg', 'kill', 2], ['gvg', 'vitoria', 50], ['gvg', 'ausencia', -15],
                ['guerra', 'presenca', 10], ['guerra', 'kill', 1], ['guerra', 'vitoria', 30], ['guerra', 'ausencia', -10],
                ['treino', 'presenca', 5], ['treino', 'ausencia', -5],
                ['x1', 'vitoria', 20], ['x1', 'derrota', 0],
                ['recrutamento', 'aprovado', 10]
            ];
            const stmt = db.prepare(`INSERT INTO pontuacao_regras (tipo_atividade, acontecimento, pontos) VALUES (?, ?, ?)`);
            regras.forEach(r => stmt.run(r));
            stmt.finalize();
        }
    });

    // Seed: Admin Padrão (Login: admin, Senha: admin123)
    db.get(`SELECT count(*) as count FROM oficiais`, (err, row) => {
        if (row.count === 0) {
            const hash = bcrypt.hashSync('admin123', 10);
            db.run(`INSERT INTO oficiais (login, senha_hash, papel) VALUES (?, ?, ?)`, ['admin', hash, 'lider']);
        }
    });
});

module.exports = db;
