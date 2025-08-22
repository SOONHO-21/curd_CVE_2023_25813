const express = require('express');
const path = require('path');
const { sequelize, Post, User } = require('./db');

const app = express();
app.use(express.urlencoded({ extended: true }));
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

const session = require('express-session');
const { Op, DataTypes } = require('sequelize');


// 안전한 정렬 파서(화이트리스트)
const SAFE_SORT_COLUMNS = new Set(['id']);	// 허용 컬럼만. 여기서는 id만
function parseSafeSort(s) {
	const [colRaw, dirRaw] = String(s || '').trim().split(/\s+/);
	const col = SAFE_SORT_COLUMNS.has(colRaw) ? colRaw : 'id';
	const dir = (dirRaw || 'DESC').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';	//Default 값 : 'DESC'
	return [col, dir];
}

app.use(session({
	secret: 'mysecret',		// 아무 문자열
	resave: false,
	saveUninitialized: true
}));

// 홈(글 목록 + 검색)
app.get('/', (req, res) => {
	// 로그인 안 한 경우 auth 페이지
	if (!req.session.user) {
		return res.render('auth');
	}
	// 로그인 한 경우 글 목록
	res.redirect('/posts');
});

// 취약한 코드
// app.get('/posts', async (req, res) => {
// 	const s = req.query.s || 'id DESC';

// 	try {
// 		const posts = await Post.findAll({
// 			// CVE 핵심: literal 내부에 :param, replacements 동시 사용
// 			order: sequelize.literal(s),   // <- 여기서 param 안 쓰고 raw 문자열 넣어야 ORDER BY 동작

// 			// CVE 패턴 삽입 (where에 :one 치환)
// 			where: sequelize.literal('1 = :one'),

// 			replacements: { one: 1 }
// 		});

// 		res.render('index', {
// 			posts,
// 			search: '',
// 			sort: (s.split(' ')[0] || 'id'),
// 			dir: (s.split(' ')[1] || 'DESC')
// 		});
// 	} catch (err) {
// 		console.error('목록 에러:', err);
// 		res.status(500).send('에러');
// 	}
// });

// 취약점 패치버전 코드
// 글 목록 (안전: 정렬 화이트리스트 + ORM 빌더만 사용)
app.get('/posts', async (req, res) => {
	const [col, dir] = parseSafeSort(req.query.s || 'id DESC');

	try {
		const posts = await Post.findAll({
			// (패치) literal 제거, 안전한 order 배열 사용
			order: [[sequelize.col(col), dir]],
			// (패치) where에 literal/replacements 사용 금지 (필요시 객체형 조건만 사용)
		});

		res.render('index', {
			posts,
			search: '',
			sort: col,
			dir
		});
	} catch (err) {
		console.error('목록 에러:', err);
		res.status(500).send('에러');
	}
});

// 새 글 작성 폼
app.get('/new', requireLogin, (req, res) => {
	res.render('new');
});

// 새 글 작성 처리
app.post('/new', requireLogin, async (req, res) => {
	const { title, content } = req.body;
	await Post.create({
		title,
		content,
		userId: req.session.user.id		// 작성자 id 저장
	});
	res.redirect('/posts');
});

// 글 상세 보기 (CVE 재현 버전)
// - 본문: 안전(findByPk)
// - 관련 글: CVE 패턴 (literal + :param + replacements 동시 사용)
// 상세보기 + 관련 글(5개) 조회에 CVE 패턴 적용
// app.get('/posts/:id', async (req, res) => {
// 	const id = req.params.id;
// 	const s  = req.query.s || 'id DESC';	// 관련 글 정렬 (최신/오래된)

// 	const post = await Post.findByPk(id);
// 	if (!post) return res.status(404).send('Post not found');

// 	// CVE 핵심: literal 내부에 :param 두고, 같은 쿼리에 replacements 사용
// 	const related = await Post.findAll({
// 		where: {
// 			[Op.and]: [
// 			{ userId: post.userId },
// 			{ id: { [Op.ne]: post.id } },
// 			sequelize.literal('1 = :one')
// 			]
// 		},
// 		// 정렬은 실제 구문이 들어가야 동작
// 		order: sequelize.literal(s),
// 		limit: 5,
// 		replacements: { one: 1 }
// 	});

// 	res.render('show', {
// 		post,
// 		related,
// 		sort: (s.split(' ')[0] || 'id'),
// 		dir:  (s.split(' ')[1] || 'DESC')
// 	});
// });

// 글 상세보기
// 본문: findByPk(안전)
// 관련 글: ORM where + 안전 정렬만 사용
app.get('/posts/:id', async (req, res) => {
	// id 정수 검증
	const id = Number.parseInt(req.params.id, 10);
	if (!Number.isInteger(id)) return res.status(400).send('Invalid id');

	// 정렬도 화이트리스트로 제한
	const [col, dir] = parseSafeSort(req.query.s || 'id DESC');

	// 본문은 안전하게 조회
	const post = await Post.findByPk(id);
	if (!post) return res.status(404).send('Post not found');

	// 관련 글도 객체 기반 where + 안전 order 사용 (literal/replacements 금지)
	const related = await Post.findAll({
		where: {
			userId: post.userId,
			id: { [Op.ne]: post.id },
		},
		order: [[sequelize.col(col), dir]],
		limit: 5
	});

	res.render('show', { post, related, sort: col, dir });
});

// 글 수정 폼
app.get('/posts/:id/edit', requireLogin, async (req, res) => {
	const post = await Post.findByPk(req.params.id);

	if (!post) return res.status(404).send('Post not found');

	if (post.userId !== req.session.user.id) {
		return res.status(403).send('본인 글만 수정 가능합니다.');
	}

	res.render('edit', { post });
});

// 글 수정 처리
app.post('/posts/:id/edit', requireLogin, async (req, res) => {
	const { title, content } = req.body;
	const post = await Post.findByPk(req.params.id);

	if (!post) return res.status(404).send('Post not found');
	if (post.userId !== req.session.user.id) {
		return res.status(403).send('본인 글만 수정 가능합니다.');
	}

	await post.update({ title, content });
	res.redirect(`/posts/${post.id}`);
});

// 글 삭제 처리
app.post('/posts/:id/delete', requireLogin, async (req, res) => {
	const post = await Post.findByPk(req.params.id);

	if (!post) return res.status(404).send('Post not found');

	if (post.userId !== req.session.user.id) {
		return res.status(403).send('본인 글만 삭제 가능합니다.');
	}

	await post.destroy();
	res.redirect('/posts');
});

// 페이지 접근 제어
function requireLogin(req, res, next) {
	if (!req.session.user) {
		return res.redirect('/');	// 로그인 안 했으면 auth 페이지로
	}
	next();
}

// 로그인/회원가입 페이지
app.get('/auth', (req, res) => {
	res.render('auth');
});

// 회원가입 처리
app.post('/register', async (req, res) => {
	const { username, password } = req.body;

	try {
		// 중복 검사
		const exists = await User.findOne({ where: { username } });
		if (exists) return res.send('이미 존재하는 사용자명입니다.');

		await User.create({ username, password });
		res.send('회원가입 성공! 로그인 해보세요.');
	} catch (err) {
		console.error(err);
		res.status(500).send('회원가입 실패');
	}
});

app.post('/login', async (req, res) => {
    const { username, password } = req.body;
    const user = await User.findOne({ where: { username, password } });

    if (!user) return res.send('로그인 실패: 아이디/비밀번호 확인');

    // 세션에 사용자 정보 저
    req.session.user = { id: user.id, username: user.username };
    res.redirect('/posts');		// 로그인 성공 -> 글 목록 페이지로 이동
});

app.get('/logout', (req, res) => {
	req.session.destroy(() => {
		res.redirect('/');
	});
});

sequelize.sync().then(() => {
	app.listen(3000, () => console.log('Server running on http://localhost:3000'));
}).catch(err => {
	console.error('Sequelize sync error:', err);
});