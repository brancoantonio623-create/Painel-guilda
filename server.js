const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const path = require('path');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

app.use(session({
    secret: 'freefire-guild-secret-key',
    resave: false,
    saveUninitialized: true,
    cookie: { secure: false, maxAge: 24 * 60 * 60 * 1000 }
}));

// Middleware de Autenticação
const requireAuth = (req, res, next) => {
    if (req.session.userId) next();
    else res.status(401).json({ erro: 'Não autorizado' });
};

// --- ROTAS DE LOGIN ---
app.post('/api/login', (req, res) => {
    const { login, senha } = req.body;
    db.get(`SELECT * FROM oficiais WHERE login = ?`, [login], (err, user) => {
        if (err || !user || !bcrypt.compareSync(senha, user.senha_hash)) {
            return res.status(401).json({ erro: 'Login ou senha inválidos' });
        }
        req.session.userId = user.id;
        req.session.login = user.login;
        req.session.papel = user.papel;
        res.json({ sucesso: true, login: user.login, papel: user.papel });
    });
});

app.post('/api/logout', (req, res) => {
    req.session.destroy();
    res.json({ sucesso: true });
});

app.get('/api/me', (req, res) => {
    if (req.session.userId) res.json({ logado: true, login: req.session.login, papel: req.session.papel });
    else res.json({ logado: false });
});

// --- ROTAS DE MEMBROS ---
app.get('/api/membros', requireAuth, (req, res) => {
    db.all(`SELECT * FROM membros ORDER BY nome ASC`, [], (err, rows) => {
        if (err) return res.status(500).json({ erro: err.message });
        res.json(rows);
    });
});

app.post('/api/membros', requireAuth, (req, res) => {
    const { nome, id_jogo, funcao } = req.body;
    db.run(`INSERT INTO membros (nome, id_jogo, funcao) VALUES (?, ?, ?)`, [nome, id_jogo, funcao || 'membro'], function(err) {
        if (err) return res.status(500).json({ erro: err.message });
        res.json({ sucesso: true, id: this.lastID });
    });
});

app.delete('/api/membros/:id', requireAuth, (req, res) => {
    db.run(`DELETE FROM membros WHERE id = ?`, [req.params.id], function(err) {
        if (err) return res.status(500).json({ erro: err.message });
        res.json({ sucesso: true });
    });
});

// --- ROTAS DE ATIVIDADES E PONTUAÇÃO AUTOMÁTICA ---
app.get('/api/atividades', requireAuth, (req, res) => {
    db.all(`SELECT a.*, o.login as criador_nome FROM atividades a LEFT JOIN oficiais o ON a.criado_por = o.id ORDER BY a.data DESC`, [], (err, rows) => {
        if (err) return res.status(500).json({ erro: err.message });
        res.json(rows);
    });
});

app.post('/api/atividades', requireAuth, (req, res) => {
    const { tipo, data, descricao, resultado, participacoes } = req.body;
    const criado_por = req.session.userId;

    db.run(`INSERT INTO atividades (tipo, data, descricao, resultado, criado_por) VALUES (?, ?, ?, ?, ?)`,
        [tipo, data, descricao, resultado, criado_por],
        function(err) {
            if (err) return res.status(500).json({ erro: err.message });
            const atividadeId = this.lastID;

            // Processa as participações e aplica a pontuação automática
            db.all(`SELECT * FROM pontuacao_regras WHERE tipo_atividade = ?`, [tipo], (err, regras) => {
                const regraMap = {};
                regras.forEach(r => regraMap[r.acontecimento] = r.pontos);

                const stmt = db.prepare(`INSERT INTO participacao (atividade_id, membro_id, presenca, kills, pontos_ganhos) VALUES (?, ?, ?, ?, ?)`);
                
                participacoes.forEach(p => {
                    let pontos = 0;
                    if (p.presenca) pontos += (regraMap['presenca'] || 0);
                    else pontos += (regraMap['ausencia'] || 0);
                    
                    if (p.kills) pontos += (p.kills * (regraMap['kill'] || 0));
                    
                    // Se o resultado da atividade for 'vitoria' (GvG, X1, Guerra)
                    if (resultado === 'vitoria' && p.presenca) {
                        pontos += (regraMap['vitoria'] || 0);
                    } else if (resultado === 'derrota' && p.presenca) {
                        pontos += (regraMap['derrota'] || 0);
                    }

                    stmt.run([atividadeId, p.membro_id, p.presenca ? 1 : 0, p.kills || 0, pontos]);
                });
                stmt.finalize();
                res.json({ sucesso: true, id: atividadeId });
            });
        }
    );
});

// --- ROTAS DE RANKING ---
app.get('/api/ranking', requireAuth, (req, res) => {
    db.all(`
        SELECT m.id, m.nome, m.id_jogo, m.funcao, 
               COALESCE(SUM(p.pontos_ganhos), 0) as total_pontos
        FROM membros m
        LEFT JOIN participacao p ON m.id = p.membro_id
        GROUP BY m.id
        ORDER BY total_pontos DESC
    `, [], (err, rows) => {
        if (err) return res.status(500).json({ erro: err.message });
        res.json(rows);
    });
});

// --- ROTAS DE REGRAS (EDITÁVEIS) ---
app.get('/api/regras', requireAuth, (req, res) => {
    db.all(`SELECT * FROM pontuacao_regras ORDER BY tipo_atividade, acontecimento`, [], (err, rows) => {
        if (err) return res.status(500).json({ erro: err.message });
        res.json(rows);
    });
});

app.put('/api/regras/:id', requireAuth, (req, res) => {
    db.run(`UPDATE pontuacao_regras SET pontos = ? WHERE id = ?`, [req.body.pontos, req.params.id], function(err) {
        if (err) return res.status(500).json({ erro: err.message });
        res.json({ sucesso: true });
    });
});

// --- ROTAS DE AVISOS ---
app.get('/api/avisos', requireAuth, (req, res) => {
    db.all(`SELECT * FROM avisos ORDER BY data DESC`, [], (err, rows) => {
        if (err) return res.status(500).json({ erro: err.message });
        res.json(rows);
    });
});

app.post('/api/avisos', requireAuth, (req, res) => {
    db.run(`INSERT INTO avisos (texto) VALUES (?)`, [req.body.texto], function(err) {
        if (err) return res.status(500).json({ erro: err.message });
        res.json({ sucesso: true });
    });
});

// Inicia o servidor
app.listen(PORT, () => {
    console.log(`Servidor rodando na porta ${PORT}`);
});
