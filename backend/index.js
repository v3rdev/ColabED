require("dotenv").config();
const express = require("express");
const cors = require("cors");
const { neon } = require("@neondatabase/serverless");
const crypto = require("crypto");

const app = express();
const port = Number(process.env.PORT) || 3001;
const sql = neon(process.env.DATABASE_URL);
const allowedOrigins = new Set([
    "https://v3rdev.github.io",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:8000",
    "http://127.0.0.1:8000"
]);

app.use(cors({
    origin(origin, callback) {
        if (!origin || allowedOrigins.has(origin)) {
            callback(null, true);
            return;
        }
        callback(null, false);
    }
}));
app.use(express.json({ limit: "2mb" }));

app.use((request, response, next) => {
    const origin = request.get("Origin");
    if (origin && !allowedOrigins.has(origin)) {
        return response.status(403).json({ error: "Origem não autorizada." });
    }
    next();
});

let initializationPromise = null;

app.get("/api/health", (_request, response) => {
    response.json({
        ok: true,
        databaseConfigured: Boolean(process.env.DATABASE_URL)
    });
});

async function initializeDatabase() {
    await sql`
        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            email TEXT UNIQUE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    `;
    await sql`
        CREATE TABLE IF NOT EXISTS posts (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            preamble TEXT NOT NULL,
            body TEXT NOT NULL,
            bib TEXT,
            bib_open BOOLEAN NOT NULL DEFAULT FALSE,
            position INTEGER NOT NULL DEFAULT 0,
            author_id TEXT NOT NULL REFERENCES users(id),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    `;
    await sql`
        CREATE TABLE IF NOT EXISTS comments (
            id TEXT PRIMARY KEY,
            text TEXT NOT NULL,
            post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
            author_id TEXT NOT NULL REFERENCES users(id),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    `;
}

function ensureDatabaseInitialized() {
    if (!initializationPromise) {
        initializationPromise = initializeDatabase();
    }
    return initializationPromise;
}

app.use(async (_request, _response, next) => {
    try {
        await ensureDatabaseInitialized();
        next();
    } catch (error) {
        next(error);
    }
});

function mapPost(row, comments = []) {
    return {
        id: row.id,
        title: row.title,
        preamble: row.preamble,
        body: row.body,
        bib: row.bib || "",
        bibOpen: row.bib_open,
        position: row.position,
        author: row.author_name,
        authorId: row.author_id,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        comments: comments.map(comment => ({
            id: comment.id,
            text: comment.text,
            author: comment.author_name,
            date: comment.created_at
        }))
    };
}

app.get("/api/posts", async (_request, response, next) => {
    try {
        const posts = await sql`
            SELECT p.*, u.name AS author_name
            FROM posts p
            JOIN users u ON u.id = p.author_id
            ORDER BY p.position ASC, p.created_at ASC
        `;
        const comments = await sql`
            SELECT c.*, u.name AS author_name
            FROM comments c
            JOIN users u ON u.id = c.author_id
            ORDER BY c.created_at ASC
        `;
        const commentsByPost = {};
        for (const comment of comments) {
            (commentsByPost[comment.post_id] ||= []).push(comment);
        }
        response.json(posts.map(post => mapPost(post, commentsByPost[post.id])));
    } catch (error) {
        next(error);
    }
});

app.put("/api/posts/order", async (request, response, next) => {
    try {
        const ids = request.body.ids;
        if (!Array.isArray(ids)) {
            return response.status(400).json({ error: "Lista de IDs inválida." });
        }
        if (ids.length !== new Set(ids).size) {
            return response.status(400).json({ error: "A lista de IDs contém duplicatas." });
        }
        const existingPosts = await sql`SELECT id FROM posts`;
        const existingIds = new Set(existingPosts.map(post => post.id));
        if (ids.length !== existingIds.size) {
            return response.status(400).json({ error: "A lista deve conter todas as postagens." });
        }
        if (ids.some(id => !existingIds.has(id))) {
            return response.status(400).json({ error: "A lista contém IDs inexistentes." });
        }
        await sql`
            WITH new_order AS (
                SELECT id, (position - 1) AS position
                FROM unnest(${ids}::text[]) WITH ORDINALITY AS ordered(id, position)
            )
            UPDATE posts
            SET position = new_order.position, updated_at = NOW()
            FROM new_order
            WHERE posts.id = new_order.id
        `;
        response.json({ ok: true });
    } catch (error) {
        next(error);
    }
});

app.post("/api/posts", async (request, response, next) => {
    try {
        const { title, preamble, body, bib, bibOpen, author, id } = request.body;
        if (!title || !body || !author) {
            return response.status(400).json({ error: "Título, conteúdo e autor são obrigatórios." });
        }

        const userRows = await sql`
            SELECT id FROM users WHERE name = ${author} LIMIT 1
        `;
        let authorId = userRows[0]?.id;
        if (!authorId) {
            const createdUsers = await sql`
                INSERT INTO users (id, name)
                VALUES (${crypto.randomUUID()}, ${author})
                RETURNING id
            `;
            authorId = createdUsers[0].id;
        }

        const positionRows = await sql`SELECT COALESCE(MAX(position), -1) + 1 AS position FROM posts`;
        const postId = id || crypto.randomUUID();
        await sql`
            INSERT INTO posts (id, title, preamble, body, bib, bib_open, position, author_id)
            VALUES (${postId}, ${title}, ${preamble || ""}, ${body}, ${bib || ""}, ${Boolean(bibOpen)}, ${positionRows[0].position}, ${authorId})
        `;
        const rows = await sql`
            SELECT p.*, u.name AS author_name
            FROM posts p JOIN users u ON u.id = p.author_id
            WHERE p.id = ${postId}
        `;
        response.status(201).json(mapPost(rows[0]));
    } catch (error) {
        next(error);
    }
});

app.put("/api/posts/:id", async (request, response, next) => {
    try {
        const { title, preamble, body, bib, bibOpen, author } = request.body;
        const existing = await sql`
            SELECT p.author_id, u.name AS author_name
            FROM posts p JOIN users u ON u.id = p.author_id
            WHERE p.id = ${request.params.id}
            LIMIT 1
        `;
        if (!existing.length) {
            return response.status(404).json({ error: "Postagem não encontrada." });
        }

        await sql`
            UPDATE posts
            SET title = ${title}, preamble = ${preamble || ""}, body = ${body},
                bib = ${bib || ""}, bib_open = ${Boolean(bibOpen)}, updated_at = NOW()
            WHERE id = ${request.params.id}
        `;
        const rows = await sql`
            SELECT p.*, u.name AS author_name
            FROM posts p JOIN users u ON u.id = p.author_id
            WHERE p.id = ${request.params.id}
        `;
        response.json(mapPost(rows[0]));
    } catch (error) {
        next(error);
    }
});

app.delete("/api/posts/:id", async (request, response, next) => {
    try {
        await sql`DELETE FROM posts WHERE id = ${request.params.id}`;
        response.status(204).end();
    } catch (error) {
        next(error);
    }
});

app.post("/api/posts/:postId/comments", async (request, response, next) => {
    try {
        const { text, author } = request.body;
        if (!text || !author) {
            return response.status(400).json({ error: "Comentário e autor são obrigatórios." });
        }
        let userRows = await sql`SELECT id FROM users WHERE name = ${author} LIMIT 1`;
        let authorId = userRows[0]?.id;
        if (!authorId) {
            const createdUsers = await sql`
                INSERT INTO users (id, name)
                VALUES (${crypto.randomUUID()}, ${author})
                RETURNING id
            `;
            authorId = createdUsers[0].id;
        }
        const commentId = crypto.randomUUID();
        await sql`
            INSERT INTO comments (id, text, post_id, author_id)
            VALUES (${commentId}, ${text}, ${request.params.postId}, ${authorId})
        `;
        response.status(201).json({ id: commentId, text, author, postId: request.params.postId });
    } catch (error) {
        next(error);
    }
});

app.put("/api/posts/:postId/comments/:commentId", async (request, response, next) => {
    try {
        const updated = await sql`
            UPDATE comments
            SET text = ${request.body.text}, updated_at = NOW()
            WHERE id = ${request.params.commentId} AND post_id = ${request.params.postId}
            RETURNING id, text
        `;
        if (!updated.length) {
            return response.status(404).json({ error: "Comentário não encontrado." });
        }
        response.json({ id: updated[0].id, text: updated[0].text });
    } catch (error) {
        next(error);
    }
});

app.use((error, _request, response, _next) => {
    console.error(error);
    response.status(500).json({ error: "Erro interno no servidor." });
});

if (require.main === module) {
    ensureDatabaseInitialized()
        .then(() => app.listen(port, () => {
            console.log(`ColabED API listening on port ${port}`);
        }))
        .catch(error => {
            console.error("Não foi possível inicializar o banco:", error);
            process.exit(1);
        });
}

module.exports = app;
