"""Render the two editable Markdown editions into print PDFs and bilingual SVG figures.
Run python3 docs/atlas/render.py with ReportLab and Arial or Liberation Sans installed.
For another font family set NS_FONT and NS_BOLD to the regular and bold TTF files.
"""

from pathlib import Path
import os
import re
from math import atan2, sin, cos
from xml.sax.saxutils import escape

from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4
from reportlab.lib.colors import HexColor
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
FIG = HERE / "figures"
PDF = ROOT / "output/pdf"
for folder in [FIG, PDF]:
    folder.mkdir(exist_ok=True, parents=True)
for face, env, macfile, linuxfile in [
    ("R", "NS_FONT", "Arial", "LiberationSans-Regular"),
    ("B", "NS_BOLD", "Arial Bold", "LiberationSans-Bold"),
]:
    options = [
        os.getenv(env, ""),
        f"/System/Library/Fonts/Supplemental/{macfile}.ttf",
        f"/usr/share/fonts/truetype/liberation2/{linuxfile}.ttf",
        f"/usr/share/fonts/truetype/liberation/{linuxfile}.ttf",
    ]
    path = next((s for s in options if Path(s).is_file()), None)
    if not path:
        raise RuntimeError(f"Set {env} to a Cyrillic-capable TTF path.")
    pdfmetrics.registerFont(TTFont(face, path))

ink, dim, dark, mid, indigo = "#141C39", "#465672", "#10162F", "#262E58", "#5444B6"
paper, white, grid, sea, mint, lilac, orange, line = (
    "#F1F4FC",
    "#FFFFFF",
    "#E3E8F7",
    "#046D62",
    "#74F2CF",
    "#BCB9FF",
    "#FFBF83",
    "#CFD7EA",
)
W, H = A4
width = pdfmetrics.stringWidth


def tr(en, ru):
    return ru if lang == "ru" else en


def loc(label):
    return tr(*label.split("|", 1)) if "|" in label else label


# All coordinates in the artwork use a top-left origin. This single drawing
# model keeps SVG text selectable and embeds identical vector geometry in PDF.
class Draw:
    def __init__(self, name=None, title="", x=0, y=0, w=W, h=H, scale=1):
        self.name = name
        self.w, self.h = w, h
        self.svg = [
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}" role="img">',
            f"<title>{escape(title)}</title>",
        ]
        doc.saveState()
        doc.transform(scale, 0, 0, -scale, x, H - y)

    def end(self):
        doc.restoreState()
        if self.name:
            (FIG / self.name).write_text("\n".join(self.svg + ["</svg>"]) + "\n")

    def paint(self, c, s, weight):
        if c:
            doc.setFillColor(HexColor(c))
        if s:
            doc.setStrokeColor(HexColor(s))
        doc.setLineWidth(weight)
        return f'fill="{c or "none"}" stroke="{s or "none"}" stroke-width="{weight}"'

    def box(self, x, y, w, h, c, r=0, s=None, weight=1):
        st = self.paint(c, s, weight)
        doc.roundRect(x, y, w, h, r, stroke=bool(s), fill=bool(c))
        self.svg.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" {st}/>')

    def dot(self, x, y, r, c, s=None, weight=1):
        st = self.paint(c, s, weight)
        doc.circle(x, y, r, stroke=bool(s), fill=bool(c))
        self.svg.append(f'<circle cx="{x}" cy="{y}" r="{r}" {st}/>')

    def path(self, pts, c=None, s=None, weight=2):
        st = self.paint(c, s, weight)
        p = doc.beginPath()
        p.moveTo(*pts[0])
        for v in pts[1:]:
            p.lineTo(*v)
        if c:
            p.close()
        doc.drawPath(p, fill=bool(c), stroke=bool(s))
        self.svg.append(
            ("<polygon" if c else "<polyline")
            + ' points="'
            + " ".join(f"{a:.2f},{b:.2f}" for a, b in pts)
            + f'" {st}/>'
        )

    def rule(self, x, y, a, b, c=line, weight=2):
        self.path([(x, y), (a, b)], s=c, weight=weight)

    def arrow(self, pts, c=indigo, weight=3, both=False):
        self.path(pts, s=c, weight=weight)
        pairs = [(pts[-2], pts[-1])]
        if both:
            pairs.append((pts[1], pts[0]))
        for (x, y), (a, b) in pairs:
            r = atan2(b - y, a - x)
            self.path([(a, b)] + [(a - 13 * cos(r + i), b - 13 * sin(r + i)) for i in (0.48, -0.48)], c)

    def text(self, x, y, t, size=22, c=ink, face="B", align="center", limit=None):
        t = loc(str(t))
        if limit:
            size = min(size, limit * size / max(width(t, face, size), 0.01))
        if self.name and size < 15.4:
            print("Small label", self.name, round(size, 1), t)
        dx = {"left": 0, "center": 0.5, "right": 1}[align] * width(t, face, size)
        assert x - dx >= -1 and x - dx + width(t, face, size) <= self.w + 1, (self.name, t, x, size)
        yy = y + 0.34 * size
        doc.saveState()
        doc.translate(x - dx, yy)
        doc.scale(1, -1)
        doc.setFillColor(HexColor(c))
        doc.setFont(face, size)
        doc.drawString(0, 0, t)
        doc.restoreState()
        anchor = {"left": "start", "center": "middle", "right": "end"}[align]
        self.svg.append(
            f'<text x="{x}" y="{yy:.2f}" text-anchor="{anchor}" font-family="Arial,Liberation Sans,sans-serif" font-size="{size:.2f}" font-weight="{700 if face == "B" else 400}" fill="{c}">{escape(t)}</text>'
        )

    def node(self, x, y, w, h, t, sub="", tone=white):
        self.box(x, y, w, h, tone, 12, line if tone == white else None, 2)
        fg = white if tone in (mid, indigo, sea, dark) else ink
        self.text(x + w / 2, y + h / 2 - (13 if sub else 0), t, 22, fg, limit=w - 22)
        if sub:
            self.text(x + w / 2, y + h / 2 + 15, sub, 18, white if fg == white else dim, "R", limit=w - 20)

    def tag(self, x, y, t, c=indigo):
        self.text(x, y, t, 18, c, "B", "left")

    def row(self, labels, y=132, h=88, tones=None):
        n = len(labels)
        w = (920 - 42 * (n - 1)) / n
        for i, label in enumerate(labels):
            x = 40 + (w + 42) * i
            if isinstance(label, str):
                label = (label, "")
            self.node(
                x, y, w, h, *label, tone=(tones[i] if tones else [mid, white, indigo, mint, white][i])
            )
            if i:
                self.arrow([(x - 37, y + h / 2), (x - 5, y + h / 2)])

    def badge(self, x, y, n, bg=mid, fg=white):
        self.dot(x, y, 20, bg)
        self.text(x, y, n, 20, fg)


def hero(g):
    g.box(0, 0, 1000, 610, dark)
    for i in range(26, 1000, 36):
        for j in range(23, 600, 36):
            g.dot(i, j, 1.4, "#343B66")
    for a, b in [(136, 95), (903, 99), (773, 554), (957, 338), (322, 496), (60, 299), (592, 63)]:
        g.path(
            [
                (a, b - 13),
                (a + 3, b - 3),
                (a + 12, b),
                (a + 3, b + 3),
                (a, b + 13),
                (a - 3, b + 3),
                (a - 12, b),
                (a - 3, b - 3),
            ],
            lilac,
        )
    g.dot(493, 94, 48, lilac)
    g.dot(510, 80, 43, dark)
    g.arrow([(477, 98), (529, 98)], mint, 6)

    # Isometric bases, device screens and status LEDs.
    def slab(a, b, w, h, t, top, front, side):
        pts = [(a - w, b), (a, b - h), (a + w, b), (a, b + h)]
        g.path([pts[0], pts[-1], (a, b + h + t), (a - w, b + t)], front)
        g.path([pts[2], pts[-1], (a, b + h + t), (a + w, b + t)], side)
        g.path(pts, top)

    for a, b, w in [(184, 385, 141), (499, 273, 157), (808, 384, 157), (501, 501, 132)]:
        slab(a, b, w, int(w * 0.48), 23, "#363C6D", "#252C55", "#1C2345")
        slab(a, b - 10, w, int(w * 0.48), 5, "#2C3561", "#7175BE", "#878AE8")
    for pts, c in [
        ([(183, 373), (331, 302), (412, 341), (500, 298)], mint),
        ([(505, 292), (584, 331), (663, 292), (799, 359)], lilac),
        ([(498, 336), (498, 454)], mint),
        ([(270, 425), (368, 472), (435, 440)], lilac),
        ([(560, 455), (627, 487), (712, 446)], mint),
    ]:
        g.path(pts, s=c, weight=5)
        for a, b in pts[1:-1]:
            g.dot(a, b, 7, dark, c, 3)
    for v in [0, 49, 98]:
        y = 244 - v
        slab(500, y, 106, 50, 38, "#CFCDFF", "#7567CC", "#5143AC")
        for step in range(3):
            g.dot(415 + step * 14, y + 24 + step * 6, 4, mint)
        g.rule(519, y + 60, 586, y + 28, mint, 4)
    g.path([(461, 145), (500, 127), (539, 145), (500, 164)], mid)
    g.path([(478, 144), (500, 135), (522, 144), (500, 154)], mint)

    # Phone with a miniature decision view.
    def screen(x, y, w, h, d, flip=1):
        def p(a, b):
            return (x + a, y + b + flip * a * 0.42)

        def patch(a, b, u, v, c):
            g.path([p(a, b), p(a + u, b), p(a + u, b + v), p(a, b + v)], c)

        patch(-7, 6, w, h, "#6569C6")
        patch(0, 0, w, h, lilac)
        patch(6, 6, w - 12, h - 12, mid)
        patch(15, 20, w * 0.32, 7, mint)
        patch(15, 39, w * 0.66, 5, lilac)
        patch(15, 52, w * 0.48, 5, lilac)
        if d:
            patch(15, 78, w - 30, 47, "#424A87")
            patch(15, h - 36, w - 30, 17, mint)
        else:
            for j, v in enumerate([55, 92, 75, 110, 64]):
                patch(16, 73 + j * 13, v, 5, mint if j == 2 else lilac)
            patch(137, 21, 27, h - 47, "#434C8E")
            for j in range(3):
                g.dot(*p(150, 38 + j * 21), 5, mint)

    screen(140, 172, 98, 185, 1)
    screen(711, 240, 182, 154, 0, -1)
    g.path([(711, 394), (893, 318), (945, 346), (763, 424)], lilac)
    for i in range(3):
        g.rule(731 + i * 11, 394 + i * 6, 889 + i * 11, 328 + i * 6, mid, 4)
    for i in range(3):
        slab(501, 499 - i * 16, 72, 34, 10, [indigo, lilac, mint][i], indigo, "#6E75C7")
    for a in (472, 495, 518):
        g.dot(a, 466, 5, mid)


def diagram(n, g):
    g.box(0, 0, 1000, 370, paper, 18)
    tag, node, row, arrow, T, B, L = g.tag, g.node, g.row, g.arrow, g.text, g.box, g.rule

    def cap(t, y=327):
        T(500, y, t, 20, dim, "B", limit=916)

    def band(y, t, sub="", tone=mid):
        node(40, y, 920, 62, t, sub, tone)

    def steps(items):
        for i, (title, sub, value) in enumerate(items):
            y = 55 + i * 86
            if i:
                L(66, y - 63, 66, y - 20, indigo, 3)
            g.badge(66, y, i + 1, indigo if i % 2 else mid)
            T(110, y - 12, title, 22, ink, "B", "left", 508)
            T(110, y + 15, sub, 18, dim, "R", "left", 530)
            node(657, y - 28, 302, 56, value, tone=(mint if i == len(items) - 1 else white))

    def split(items):
        for i, (title, subtitle, lines, color) in enumerate(items):
            x = 36 + i * 483
            B(x, 30, 445, 310, white, 15, line, 2)
            B(x + 17, 47, 411, 66, color, 10)
            T(x + 222, 80, title, 23, white if color != mint else ink, limit=390)
            T(x + 222, 147, subtitle, 19, dim, "R", limit=400)
            for k, t in enumerate(lines):
                g.dot(x + 38, 196 + 50 * k, 6, indigo if i == 0 else sea)
                T(x + 58, 196 + 50 * k, t, 20, ink, "B", "left", 365)

    if n == 1:
        tag(44, 42, "CONTROL|УПРАВЛЕНИЕ")
        tag(652, 42, "EXECUTION|ИСПОЛНЕНИЕ", sea)
        L(594, 22, 594, 348, line, 2)
        node(36, 94, 188, 92, "Browser|Браузер", "Phone / Web|Телефон / ПК", white)
        node(296, 94, 232, 92, "Service|Сервис", "Rules + queue|Правила и очередь", mid)
        node(300, 248, 224, 78, "Online records|История", "Decisions · usage|Решения · расход", lilac)
        node(
            658,
            89,
            286,
            98,
            "Local application|Локальное приложение",
            "Agents + adapters|Агенты и адаптеры",
            sea,
        )
        node(626, 251, 149, 76, "AI", "Local / API|На ПК / API", mint)
        node(807, 251, 159, 76, "Tools|Инструменты", "Git · Jira · CI")
        arrow([(230, 140), (289, 140)], both=True)
        arrow([(533, 140), (651, 140)], both=True)
        arrow([(412, 191), (412, 243)], both=True)
        for x in [700, 887]:
            arrow([(x, 191), (x, 245)], sea)
    elif n == 2:
        split(
            [
                (
                    "Shared website|Общий сайт",
                    "Open registration|Открытая регистрация",
                    [
                        "Service run by NightShift|Сервис ведёт NightShift",
                        "Personal and team projects|Личные и командные проекты",
                        "Computer A · Desktop|Машина A · трей",
                    ],
                    indigo,
                ),
                (
                    "Self-hosting|Своя установка",
                    "Independent address and accounts|Собственный адрес и аккаунты",
                    [
                        "Team-operated backups|Резервные копии у команды",
                        "No central login|Без общей регистрации",
                        "Computer B · Headless|Машина B · без интерфейса",
                    ],
                    sea,
                ),
            ]
        )
    elif n == 3:
        band(23, "Browser API   /   Machine gateway|API браузера   /   Шлюз для машин")
        for i, t in enumerate(
            ["Rights|Доступ", "Projects|Проекты", "Workflow|Процессы", "Dispatch|Задания", "Ledger|Учёт"]
        ):
            x = 40 + i * 186
            node(x, 132, 176, 60, t, tone=white if i < 2 else lilac)
            arrow([(x + 88, 91), (x + 88, 126)])
            L(x + 88, 192, x + 88, 223, indigo, 3)
        B(40, 223, 920, 42, mint, 8)
        T(
            500,
            244,
            "One commit   /   claim + reservation + outbox|Одна транзакция   /   назначение + резерв + outbox",
            21,
        )
        node(40, 284, 453, 60, "PostgreSQL   ·   OLTP", tone=mid)
        node(508, 284, 452, 60, "Outbox   /   Events|Outbox   /   События", tone=white)
    elif n == 4:
        for k, items in enumerate(
            [
                ["Project|Проект", "Feature|Функция", "Run|Запуск", "Plan|План"],
                ["Receipt|Расход", "Invocation|Вызов", "Attempt|Попытка", "Step|Шаг"],
            ]
        ):
            for i, t in enumerate(items):
                x = 34 + 244 * i
                y = 56 + k * 152
                node(
                    x,
                    y,
                    200,
                    74,
                    t,
                    ["ID", "F17", "R9", "P1 / P2", "C1…C4", "invocationId", "attemptId", "API"][k * 4 + i],
                    (mid if i == k else white),
                )
                if i:
                    p = [(x - 41, y + 37), (x - 4, y + 37)]
                    arrow(p[::-1] if k else p)
                    T(x - 22, y - 1, "1:N", 16, dim)
        arrow([(866, 134), (866, 203)])
        T(906, 168, "1:N", 17, dim)
        cap(
            "1:N   /   One parent can have many children|1:N   /   Одному объекту может соответствовать несколько записей"
        )
    elif n == 5:
        steps(
            [
                (
                    "Online decision|Решение на сайте",
                    "Author · answer · version|Автор · ответ · версия",
                    "Saved|Сохранено",
                ),
                (
                    "Sync request|Запрос синхронизации",
                    "Machine offline|Машина выключена",
                    "Waiting for Git|Ожидает Git",
                ),
                (
                    "Local adapter|Локальный адаптер",
                    "Check grant and base revision|Сверка прав и базовой версии",
                    "Task branch|Ветка задачи",
                ),
                (
                    "Remote commit|Удалённый коммит",
                    "Read back and compare|Прочитать и сравнить",
                    "Verified|Подтверждено",
                ),
            ]
        )
    elif n == 6:
        x = [125, 495, 872]
        for a, t in zip(x, ["Phone|Телефон", "Service|Сервис", "Local app|Приложение"]):
            node(a - 102, 18, 204, 47, t, tone=mid)
            L(a, 65, a, 346, line, 3)
        for i, (a, b, t) in enumerate(
            [
                (0, 1, "POST /projects/{id}/runs"),
                (1, 0, "202 · runId"),
                (1, 2, "lease + invocationId"),
                (2, 1, "event · seq 1"),
                (2, 1, "receipt · seq 2"),
                (1, 0, "decision required|нужно решение"),
            ]
        ):
            y = 105 + 46 * i
            arrow([(x[a], y), (x[b], y)], indigo if a != 2 else sea)
            T((x[a] + x[b]) / 2, y - 16, t, 18, ink)
    elif n == 7:
        tag(38, 38, "P2    /    R9    /    F17")
        for a, b, c, d in [
            (175, 186, 232, 95),
            (175, 186, 232, 186),
            (175, 186, 232, 280),
            (370, 95, 436, 136),
            (370, 186, 436, 136),
            (370, 280, 645, 249),
            (573, 136, 645, 96),
            (573, 136, 645, 249),
            (783, 96, 842, 186),
            (783, 249, 842, 186),
        ]:
            arrow([(a, b), (c, d)])
        for x, y, t, bg in [
            (37, 186, "Contract|Контракт", mid),
            (232, 95, "API", white),
            (232, 186, "Web", white),
            (232, 280, "Fixtures|Данные", white),
            (436, 136, "Build|Сборка", indigo),
            (645, 96, "Review|Ревью", white),
            (645, 249, "QA", white),
            (842, 186, "Accept|Приёмка", mint),
        ]:
            node(x, y - 30, 138, 60, t, tone=bg)
        cap(
            "Required inputs converge before acceptance|До приёмки должны завершиться обе обязательные проверки",
            342,
        )
    elif n == 8:
        band(22, "Desktop  /  Headless    ·    macOS  /  Windows  /  Linux")
        for i, (t, s) in enumerate(
            [
                ("Sessions|Сеансы", "input · output"),
                ("Journal|Журнал", "invocationId"),
                ("Limits|Лимиты", "CPU · GPU · RAM"),
            ]
        ):
            node(40 + i * 310, 111, 298, 78, t, s)
        B(40, 210, 920, 48, lilac, 8)
        T(
            500,
            234,
            "Adapter protocol    /    probe   ·   start   ·   collect   ·   reconcile|Протокол адаптера    /    probe   ·   start   ·   collect   ·   reconcile",
            21,
        )
        for i, t in enumerate(
            ["Agent process|Процесс агента", "Project tools|Инструменты", "IDE    /    MCP"]
        ):
            node(40 + i * 310, 278, 298, 63, t, tone=mint)
    elif n == 9:
        for i, (a, b, c) in enumerate(
            [
                ("Maya|Майя", "Initiator|Инициатор", "GitHub · Jira"),
                ("Lee|Ли", "Coding|Разработка", "AI  ·  L"),
                ("Jo|Джо", "Tests|Тесты", "AI  ·  J"),
            ]
        ):
            x = 38 + 314 * i
            node(x, 36, 294, 83, a, b, [mid, indigo, sea][i])
            arrow([(x + 147, 124), (x + 147, 185)])
            T(x + 167, 150, c, 18, dim, "B", "left", 134)
        band(
            192,
            "Retail    /    F17    /    scoped permissions|Retail    /    F17    /    ограниченные полномочия",
            tone=white,
        )
        cap(
            "A team offer gives access to capacity within the approved scope.|Команда получает только ресурс в пределах выданного разрешения.",
            305,
        )
    elif n == 10:
        tag(43, 45, "ONE SLOT    /    DISPATCH ORDER|ОДИН СЛОТ    /    ПОРЯДОК ВЫДАЧИ")
        for i, (k, c) in enumerate(
            zip(["M1", "L1", "J1", "M2", "J2", "M3"], [mid, orange, mint, lilac, mint, lilac])
        ):
            x = 44 + i * 157
            if i:
                arrow([(x - 43, 126), (x - 6, 126)])
            node(x, 87, 111, 78, k, tone=c)
        T(
            500,
            204,
            "L1 is urgent. The next regular turn stays with Jo.|L1 срочная. Следующий обычный ход остаётся у Джо.",
            20,
            dim,
        )
        for x, w, c, t in [
            (44, 364, indigo, "Maya   12|Майя   12"),
            (408, 244, sea, "Jo   8|Джо   8"),
            (652, 304, white, "Available   10|Осталось   10"),
        ]:
            B(x, 252, w, 59, c, 5)
            T(x + w / 2, 282, t, 21, ink if c == white else white)
        T(500, 336, "30 machine-hours|30 машино-часов", 17, dim)
    elif n == 11:
        tag(40, 46, "OWNER   /   PRIVATE CHECKOUT|ВЛАДЕЛЕЦ   /   ЛИЧНАЯ КОПИЯ")
        L(41, 87, 955, 87, dim, 4)
        for x in [92, 425, 864]:
            g.dot(x, 87, 10, paper, dim, 4)
        tag(40, 144, "TEAM   /   TEMPORARY WORKSPACE|КОМАНДА   /   ВРЕМЕННАЯ СРЕДА", sea)
        row(
            ["Clone|Клон", "Branch|Ветка", "Push", "Verify|Сверка", "Clean|Очистка"],
            178,
            77,
            [mid, white, white, indigo, mint],
        )
        cap(
            "Remote task branch survives normal cancellation.|При обычной отмене удалённая ветка задачи сохраняется.",
            310,
        )
    elif n == 12:
        for i, (sender, body, c) in enumerate(
            [
                ("M41   Lee|M41   Ли", "Is the selector enough?|Достаточно скрыть магазин?", white),
                ("M42   Jo|M42   Джо", "What about a direct link?|А если открыть прямую ссылку?", white),
                ("T1    AI", "Test store B as manager A.|Проверить B под ролью управляющего A.", lilac),
                (
                    "AC3   Maya|AC3   Майя",
                    "Approved. Add the denial test.|Согласовано. Добавить тест на отказ.",
                    mint,
                ),
            ]
        ):
            y = 28 + i * 81
            B(35, y, 930, 68, c, 12)
            T(61, y + 34, sender, 21, indigo, "B", "left")
            T(234, y + 34, body, 22, ink, "R", "left", 690)
    elif n == 13:
        tag(39, 42, "LIVE CALL    /    MINUTE 12|ЗВОНОК    /    МИНУТА 12")
        for i, (t, val, color) in enumerate(
            [
                ("Captured|Записано", 12, mid),
                ("Transcript|Расшифровано", 10, indigo),
                ("AI review|Анализ AI", 8, sea),
            ]
        ):
            y = 96 + i * 65
            T(40, y, t, 20, dim, "B", "left", 197)
            B(263, y - 17, 624, 34, grid, 6)
            B(263, y - 17, 52 * val, 34, color, 6)
            T(934, y, val, 22)
        B(38, 281, 924, 66, mint, 10)
        T(
            500,
            314,
            "Complete transcript saved   →   delete managed audio and video|Сохранена полная стенограмма   →   удалить аудио и видео",
            21,
        )
    elif n == 14:
        tag(42, 40, "INPUTS|ИСТОЧНИКИ")
        node(40, 80, 239, 80, "Discovery", "D8  ·  Interview|D8  ·  Интервью", mid)
        node(40, 209, 239, 80, "X-Ray", "Git  ·  Jira  ·  API", indigo)
        for y in [120, 249]:
            arrow([(287, y), (337, y), (337, 185), (395, 185)])
        node(402, 144, 212, 82, "Feature|Функция", "F17", white)
        for i, t in enumerate(["Prototype Studio", "Preview   P3", "UI Studio"]):
            y = 65 + i * 119
            arrow([(620, 185), (685, 185), (685, y), (733, y)])
            node(740, y - 32, 222, 64, t, tone=[white, lilac, mint][i])
    elif n == 15:
        B(28, 18, 944, 334, dark, 16)
        for i, c in enumerate([orange, lilac, mint]):
            g.dot(57 + i * 23, 47, 6, c)
        T(146, 47, "NightShift    /    Retail    /    F17    /    R9", 19, white, "B", "left")
        T(943, 47, "CONCEPT|МАКЕТ", 16, mint, "B", "right")
        B(51, 83, 224, 242, mid, 9)
        for i, t in enumerate(
            [
                "Plan   P1|План   P1",
                "Web    ✓|Экран    ✓",
                "API    /    AC3",
                "Review|Проверка",
                "Release|Выпуск",
            ]
        ):
            if i == 2:
                B(62, 179, 201, 35, indigo, 5)
            T(77, 111 + i * 43, t.replace("✓", "OK"), 19, (white if i < 3 else lilac), "B", "left")
        T(308, 112, "Decision needed    /    Maya|Нужно решение    /    Майя", 21, orange, "B", "left")
        T(
            308,
            161,
            "The API returned data from store B.|API вернул данные магазина B.",
            25,
            white,
            "B",
            "left",
            625,
        )
        T(
            308,
            204,
            "Reuse the role check and rerun AC3?|Применить проверку роли и повторить AC3?",
            21,
            white,
            "R",
            "left",
            619,
        )
        T(308, 246, "API    /    USD 0.130   →   0.170     ·     max 0.200", 18, lilac, "B", "left")
        node(306, 272, 250, 50, "View evidence|Доказательства", tone=white)
        node(576, 272, 265, 50, "Approve P2|Утвердить P2", tone=mint)
    elif n == 16:
        tag(40, 34, "RELEASE    /    F17|ВЫПУСК    /    F17")
        row(
            ["API + Web", "Build|Сборка", "QA + CI", "Target|Цель", "AC1–3"],
            71,
            79,
            [mid, white, white, indigo, mint],
        )
        T(42, 202, "CI   /   11 min|CI   /   11 мин", 20, dim, "B", "left")
        B(40, 234, 553, 60, lilac, 5)
        B(593, 234, 316, 60, mid, 5)
        T(316, 263, "Queue   7|Очередь   7", 22)
        T(751, 263, "Run   4|Работа   4", 21, white)
        L(830, 209, 830, 306, "#C64616", 4)
        T(830, 326, "Target  10|Цель  10", 19, "#993717")
    elif n == 17:
        tag(44, 41, "R9    /    4 REQUESTS    /    USD|R9    /    4 ЗАПРОСА    /    USD")
        for i, (title, s, f, c) in enumerate(
            [
                ("API equivalent|Эквивалент API", "0.150", 1, indigo),
                ("Allocated cost|Распределено", "0.063", 0.42, sea),
            ]
        ):
            y = 98 + i * 82
            T(42, y, title, 20, dim, "B", "left", 215)
            B(265, y - 24, 562, 48, grid, 7)
            B(265, y - 24, 562 * f, 48, c, 7)
            T(950, y, s, 26, c, "B", "right")
        L(40, 236, 960, 236)
        T(45, 279, "T1 + R9    /    107 750", 24, ink, "B", "left")
        T(951, 278, "0.156  API     /     0.066  USD", 24, sea, "B", "right")
        cap(
            "Two views of the same work. Keep the totals separate.|Две оценки одной работы. Итоги считаются отдельно.",
            328,
        )
    elif n == 18:
        tag(41, 39, "RETAIL    /    200 QUOTA UNITS|RETAIL    /    200 ЕДИНИЦ КВОТЫ")
        for x, w, c, t in [
            (40, 644, mid, "Used   140|Потрачено   140"),
            (684, 184, lilac, "Held   40|Резерв   40"),
            (868, 92, mint, "20"),
        ]:
            B(x, 72, w, 64, c, 4)
            T(x + w / 2, 105, t, 22, white if c == mid else ink)
        tag(
            41,
            203,
            "INVOICE    /    USD 100   ·   INDEPENDENT EXAMPLE|СЧЁТ    /    100 USD   ·   ОТДЕЛЬНЫЙ ПРИМЕР",
        )
        for x, w, c, t in [
            (40, 497, indigo, "Retail   54"),
            (537, 331, sea, "Atlas   36"),
            (868, 92, orange, "10"),
        ]:
            B(x, 232, w, 64, c, 4)
            T(x + w / 2, 264, t, 22, ink if c == orange else white)
        T(960, 326, "10 USD outside NightShift|10 USD вне NightShift", 18, dim, "B", "right")
    elif n == 19:
        tag(40, 36, "90 DAYS    /    FORECAST IN USD|90 ДНЕЙ    /    ПРОГНОЗ В USD")
        row(
            [
                ("Replay|Повтор", "60"),
                ("Check|Проверка", "Risk · limits|Риск · лимиты"),
                ("Live trial|Пилот", "120"),
                ("Assess|Оценка", "Quality · cost|Качество · цена"),
            ],
            76,
            88,
            [mid, white, indigo, mint],
        )
        arrow([(390, 169), (390, 209), (303, 209)], sea)
        T(290, 209, "Stop on failure|Сбой → стоп", 20, sea, "B", "right")
        B(40, 249, 920, 85, white, 12)
        T(282, 292, "120 × 4 = 480", 26, dim)
        T(713, 292, "480 − 60 − 120 = 300", 26, indigo)
        L(487, 261, 487, 320)
    elif n == 20:
        tag(36, 40, "DEPENDENCIES|ЗАВИСИМОСТИ")
        node(38, 126, 223, 85, "retail@5", "Bundle|Пакет", mid)
        node(390, 59, 221, 83, "report@4", "API", white)
        node(390, 204, 221, 83, "checks@3", "Tests|Тесты", white)
        node(747, 126, 215, 85, "access@2", "Rule|Правило", mint)
        for y in [100, 246]:
            arrow([(264, 168), (321, 168), (321, y), (384, y)])
            arrow([(615, y), (681, y), (681, 168), (739, 168)])
        cap("Both parts reference the same rule version.|Обе части ссылаются на одну версию правила.", 333)
    elif n == 21:
        steps(
            [
                (
                    "Push commit K|Отправка коммита K",
                    "Reply lost|Ответ потерян",
                    "Unknown|Исход неизвестен",
                ),
                (
                    "Stop conflicting writes|Блокировка других записей",
                    "Check the previous writer|Проверить прежнего исполнителя",
                    "Hold|Ожидание",
                ),
                (
                    "Read remote branch|Чтение удалённой ветки",
                    "Expected revision K is present|Найдена ожидаемая версия K",
                    "Verified|Подтверждено",
                ),
                (
                    "Resume the plan|Продолжение плана",
                    "Account for late usage once|Учесть запоздалый расход один раз",
                    "No repeat push|Без повтора push",
                ),
            ]
        )
    elif n == 22:
        band(22, "HTTPS   /   API   /   access checks|HTTPS   /   API   /   проверка прав")
        for i, (t, s) in enumerate(
            [
                ("Commands|Команды", "Transactional|Транзакции"),
                ("Dispatch|Диспетчер", "Outbox · lease"),
                ("Reports|Отчёты", "Read model|Проекция"),
            ]
        ):
            x = 40 + 312 * i
            arrow([(x + 148, 90), (x + 148, 130)])
            node(x, 137, 294, 85, t, s, tone=white if i != 1 else lilac)
            arrow([(x + 148, 228), (x + 148, 269)], sea)
        node(40, 277, 604, 64, "Authoritative database|Основная база", tone=sea)
        node(665, 277, 294, 64, "Read store|Данные отчётов", tone=mint)
    elif n == 23:
        split(
            [
                (
                    "Confirmed direction|Принятые решения",
                    "Product intent|Требования продукта",
                    [
                        "One server per computer|Одна машина — один сервер",
                        "Local AI execution|Локальный запуск AI",
                        "Shared and self-hosted|Общий сайт и свой сервер",
                    ],
                    sea,
                ),
                (
                    "Evidence still needed|Предстоит проверить",
                    "Integration and operations|Интеграции и эксплуатация",
                    [
                        "D03 / D04   Delegation|D03 / D04   Делегирование",
                        "D09   Isolation|D09   Изоляция",
                        "D11   Restore tests|D11   Восстановление",
                    ],
                    indigo,
                ),
            ]
        )
    elif n == 24:
        tag(39, 43, "F17    /    EVIDENCE PATH|F17    /    ЦЕПОЧКА ДОКАЗАТЕЛЬСТВ")
        row(
            [
                ("D8", "Decision|Решение"),
                ("M42", "Question|Вопрос"),
                ("AC3", "Test|Тест"),
                ("P2", "Plan|План"),
                ("F17", "Release|Релиз"),
            ],
            100,
            92,
            [mid, white, lilac, indigo, mint],
        )
        arrow([(888, 205), (888, 251), (111, 251), (111, 205)], sea)
        cap(
            "Verify the release, then trace the result back to the source.|Проверить релиз и проследить результат до исходного решения.",
            311,
        )

    elif n == 25:
        tag(38, 38, "STEP   /   API    ·    P2|ШАГ   /   API    ·    P2")
        row(
            ["Ready|Готов", "Queued|Очередь", "Assigned|Назначен", "Running|В работе", "Accepted|Принят"],
            82,
            73,
            [white, lilac, mid, indigo, mint],
        )
        arrow([(700, 157), (700, 212)], sea)
        node(548, 218, 305, 68, "Outcome unknown|Исход неизвестен", tone=orange)
        arrow([(543, 252), (303, 252), (303, 163)], sea)
        T(420, 230, "Reconcile first|После сверки", 19, sea)
        cap(
            "Repeat only when previous effects are known.|Повтор допустим после сверки последствий предыдущей попытки."
        )
    elif n == 26:
        tag(40, 37, "ORDERED EVENT STREAM   /   I8|ПОТОК СОБЫТИЙ   /   I8")
        for i, (s, c) in enumerate([("16", mint), ("?", orange), ("18", lilac), ("19", white)]):
            x = 52 + i * 238
            node(x, 78, 182, 65, s, tone=c)
            if i:
                arrow([(x - 50, 111), (x - 6, 111)])
        arrow([(620, 155), (620, 199), (380, 199), (380, 155)], sea)
        T(500, 229, "Request 17 before applying 18|Запросить 17 до применения 18", 21, sea)
        band(275, "16    →    17    →    18    →    19", tone=mid)
    elif n == 27:
        tag(40, 38, "SHARED BUDGET    /    USD|ОБЩИЙ БЮДЖЕТ    /    USD")
        for y, t, spent, held, remaining in [
            (96, "Before|Сначала", 0, 0, 50),
            (181, "A reserves|Резерв A", 0, 40, 10),
            (266, "Settled|Сверено", 25, 0, 25),
        ]:
            T(40, y, t, 22, ink, "B", "left", 189)
            x = 248
            for v, c in [(spent, mid), (held, indigo), (remaining, mint)]:
                if not v:
                    continue
                B(x, y - 27, 14 * v, 54, c, 4)
                T(x + 7 * v, y, f"{v / 1000:.3f}", 21, ink if c == mint else white)
                x += v * 14
        for i, (s, c) in enumerate(
            [("Spent|Потрачено", mid), ("Held|Резерв", indigo), ("Available|Остаток", mint)]
        ):
            g.dot(255 + i * 208, 332, 9, c)
            T(276 + i * 208, 332, s, 19, dim, "B", "left")
    elif n == 28:
        split(
            [
                (
                    "Inside the task|Внутри задачи",
                    "Limited by grant and data policy|В рамках разрешения и политики",
                    [
                        "Permitted Git revisions|Разрешённые версии Git",
                        "Selected input fragments|Выбранные фрагменты",
                        "Approved tools and model|Выбранные инструменты и модель",
                    ],
                    sea,
                ),
                (
                    "Outside the task|Вне задачи",
                    "No access through a resource offer|Выделение ресурса не даёт доступа",
                    [
                        "Owner credentials|Ключи владельца",
                        "Other workspaces|Чужие рабочие копии",
                        "Unrelated messages|Посторонняя переписка",
                    ],
                    mid,
                ),
            ]
        )


def wrap(s, font, size, maxwidth):
    result = []
    line = ""
    for word in s.split():
        if width(line + " " + word, font, size) > maxwidth and line:
            result.append(line)
            line = ""
        line = (line + " " + word).strip()
    return result + [line]


def start(key, title):
    doc.bookmarkPage(key)
    doc.addOutlineEntry(title, key, level=0)
    return Draw()


def link(x, y, w, h, key):
    doc.linkRect("", key, (x, H - y - h, x + w, H - y), relative=0, thickness=0)


def frame(g, pageno, section):
    g.dot(43, 33, 7, indigo)
    g.dot(46, 30, 6, white)
    g.text(58, 33, "NightShift", 12, ink, "B", "left")
    g.text(W - 36, 33, section, 9, dim, "B", "right")
    g.rule(36, 52, W - 36, 52, line, 0.8)
    g.rule(36, H - 45, W - 36, H - 45, line, 0.8)
    g.text(36, H - 25, "CONTENTS|СОДЕРЖАНИЕ", 8.5, indigo, "B", "left")
    link(34, H - 43, 106, 34, "contents")
    g.text(W / 2, H - 25, "29.12.2026     /     " + lang.upper(), 8.5, dim)
    g.text(W - 36, H - 25, "%02d    /    32" % pageno, 9, ink, "B", "right")


def cover():
    g = start("cover", "NightShift")
    g.box(0, 0, W, H, dark)
    g.text(41, 56, "NIGHTSHIFT      /      " + lang.upper(), 12, mint, "B", "left")
    g.text(W - 41, 56, "29.12.2026", 11, lilac, "B", "right")
    g.rule(41, 83, W - 41, 83, mid, 1)
    g.text(38, 148, "NightShift", 61, white, "B", "left")
    g.text(41, 212, "Software architecture|Архитектура программной системы", 29, lilac, "B", "left", W - 82)
    g.text(
        42,
        258,
        "Target design    /    28 illustrated chapters|Целевая модель    /    28 разделов с иллюстрациями",
        13,
        mint,
        "B",
        "left",
    )
    g.end()
    a = Draw("nightshift.svg", "NightShift", 5, 298, 1000, 610, (W - 10) / 1000)
    hero(a)
    a.end()
    g = Draw()
    g.rule(41, 692, W - 41, 692, mid, 1)
    line1 = tr("The service coordinates work.", "Сервис координирует работу.")
    line2 = tr("Connected computers run the agents.", "Подключённые компьютеры запускают агентов.")
    g.text(41, 732, line1, 17, white, "B", "left")
    g.text(41, 759, line2, 17, white, "B", "left", W - 82)
    g.text(41, 802, "OPEN CONTENTS    →|К СОДЕРЖАНИЮ    →", 10, mint, "B", "left")
    link(35, 780, 185, 50, "contents")
    g.end()
    doc.showPage()


def contents(pages):
    title = tr("Contents", "Содержание")
    g = start("contents", title)
    frame(g, 2, "ARCHITECTURE    /    " + lang.upper() if lang == "en" else "АРХИТЕКТУРА    /    RU")
    g.text(35, 90, title, 31, ink, "B", "left")
    lead = tr(
        "This is a design specification. Product decisions define the intended behavior. The stack, diagrams, screen layouts and protocols illustrate a proposed implementation. The figures in the Retail case are examples.",
        "Это проектная документация. Принятые решения задают поведение продукта. Технологии, схемы, макеты и протоколы иллюстрируют вариант реализации. В примере Retail использованы условные числа.",
    )
    for j, line1 in enumerate(wrap(lead, "R", 11.6, W - 74)):
        g.text(37, 132 + 16 * j, line1, 11.6, dim, "R", "left")
    categories = [
        "System design|Устройство системы",
        "Execution and teamwork|Исполнение и команда",
        "Delivery and economics|Поставка и экономика",
        "Operations and contracts|Эксплуатация и контракты",
    ]
    for a in range(4):
        x = 36 + (a % 2) * 268
        y = 200 + (a // 2) * 249
        g.box(x, y, 254, 29, mid, 6)
        g.text(x + 10, y + 14, categories[a], 11.8, white, "B", "left")
        for j in range(7):
            i = a * 7 + j
            yy = y + 46 + j * 27.5
            g.text(x + 3, yy, f"{i + 1:02}", 10, indigo, "B", "left")
            g.text(x + 28, yy, pages[i][0], 11.3, ink, "R", "left", 220)
            g.rule(x, yy + 15, x + 252, yy + 15, line, 0.5)
            link(x, yy - 12, 253, 27, "ch" + str(i + 1))
    for i, t in enumerate(
        [
            "A    /    Requirements and exercises|A    /    Требования и сценарии",
            "B    /    Source documents|B    /    Исходные документы",
        ]
    ):
        g.text(39, 715 + 31 * i, t, 12, indigo, "B", "left")
        g.text(W - 38, 715 + 31 * i, str(31 + i), 11, dim, "B", "right")
        link(35, 701 + 31 * i, 520, 28, "app" + str(i))
    g.end()
    doc.showPage()


def chapter(i, fields):
    title, lead, parts, sources, groups, checks = fields
    g = start("ch" + str(i), f"{i:02}   {title}")
    frame(g, i + 2, loc("CHAPTER|РАЗДЕЛ") + f"     /     {i:02}")
    g.text(35, 87, title, 28, ink, "B", "left", W - 72)
    lines = wrap(lead, "R", 12.3, W - 73)
    assert len(lines) <= 3, (title, lines)
    for j, s in enumerate(lines):
        g.text(37, 126 + 16 * j, s, 12.3, dim, "R", "left")
    g.end()
    top = 176
    figure = Draw(f"{i:02}.{lang}.svg", title, 36, top, 1000, 370, (W - 72) / 1000)
    diagram(i, figure)
    figure.end()
    g = Draw()
    y = top + (W - 72) * 0.37 + 26
    # Fit each language to the same page template without clipping a paragraph.
    free = 732 - y
    size = 11.7
    while True:
        blocks = [(h, wrap(t, "R", size, W - 76)) for h, t in parts]
        lh = size * 1.285
        total = sum(len(ls) * lh + 24 for h, ls in blocks)
        if total <= free - 18:
            break
        size -= 0.1
        if size < 9.95:
            raise ValueError((i, title, total))
    gap = min(23, (free - total) / 2)
    for h, ls in blocks:
        g.text(37, y, h, 13.1, indigo, "B", "left", W - 76)
        y += 20
        for s in ls:
            g.text(37, y, s, size, ink, "R", "left", W - 76)
            y += lh
        y += 4 + gap
    assert y - gap - lh < 737, (title, y)
    g.box(36, 742, W - 72, 43, paper, 6)
    g.text(
        45,
        755,
        "NS   /   " + ", ".join(groups) + "      ·      " + ", ".join("V" + a for a in checks),
        9,
        indigo,
        "B",
        "left",
        W - 94,
    )
    g.text(
        45,
        772,
        loc("Sources   /   |Источники   /   ") + "   ·   ".join(n + ":" + r for n, r in sources),
        8.8,
        dim,
        "R",
        "left",
        W - 94,
    )
    link(35, 741, W - 70, 22, "app0")
    link(35, 763, W - 70, 23, "app1")
    g.end()
    doc.showPage()


def appendix(a, pages):
    title = loc(
        ["Requirements and exercises|Требования и сценарии", "Source documents|Исходные документы"][a]
    )
    g = start("app" + str(a), title)
    frame(g, 31 + a, loc("INDEX|УКАЗАТЕЛЬ") + "     /     " + "AB"[a])
    g.text(35, 90, title, 27, ink, "B", "left", W - 71)
    s = loc(
        [
            "Each NS group includes every lettered requirement in that group. V numbers identify acceptance exercises. Group 29 and V31–33 cover deferred sales.",
            "The 25 source files under the repository root are in English. Page notes give file names and line numbers. Markdown editions link to the sections.",
        ][a]
        + "|"
        + [
            "Номер NS включает все требования с буквами в этой группе. Номер V обозначает сценарий проверки. Группа 29 и V31–33 относятся к отложенным продажам.",
            "Все 25 исходных файлов в репозитории написаны на английском. Под схемами указаны имена файлов и строки. В Markdown есть ссылки на исходные разделы.",
        ][a]
    )
    for j, t in enumerate(wrap(s, "R", 11.5, W - 74)):
        g.text(37, 130 + 15 * j, t, 11.5, dim, "R", "left")
    if a == 0:
        headers = ["Chapter|Раздел", "NS", "V"]
        rows = [
            (f"{i:02}   " + t, ", ".join(groups), ", ".join(checks))
            for i, (t, _, _, _, groups, checks) in enumerate(pages, 1)
        ]
        xs = [44, 295, 413, 553]
    else:
        headers = ["Path|Путь", "Chapters|Разделы"]
        files = [
            ROOT / "README.md",
            *sorted((ROOT / "docs").glob("*.md")),
            *sorted((ROOT / "docs/architecture").glob("*.md")),
        ]
        rows = []
        for p in files:
            used = [f"{i:02}" for i, row in enumerate(pages, 1) if p.name in dict(row[3])]
            if p.name == "requirements.md":
                used = ["01–28"]
            if p.name == "validation.md":
                used = ["01–28"]
            assert used, p
            rows.append((str(p.relative_to(ROOT)), ", ".join(used)))
        xs = [44, 334, 553]
    g.box(36, 176, W - 72, 24, mid, 4)
    for x, t in zip(xs, headers):
        g.text(x, 188, t, 10, white, "B", "left")
    for i, r in enumerate(rows):
        y = 212 + i * (23.35 if a else 20.98)
        if not i % 2:
            g.box(36, y - 10, W - 72, 20, paper)
        for j, t in enumerate(r):
            g.text(
                xs[j],
                y,
                t,
                10 if j else 10.4,
                indigo if not j else ink,
                "B" if not j else "R",
                "left",
                xs[j + 1] - xs[j] - 8,
            )
        if a == 0:
            link(36, y - 10, W - 72, 20, "ch" + str(i + 1))
    g.end()
    doc.showPage()


def read_chapters(language):
    src = (HERE / f"architecture.{language}.md").read_text()
    chapters = []
    for i, b in enumerate(re.split(r"^## ", src, flags=re.M)[2:-1], 1):
        fields = b.strip().split("\n\n")
        assert len(fields) == 11, (i, fields[0], len(fields))
        title = fields[0].split(" · ", 1)[1]
        parts = [(fields[j].removeprefix("### "), fields[j + 1]) for j in [3, 5, 7]]
        sources = re.findall(r"\[(?:Source|Источник): (.*?\.md), (?:lines|строки) ([0-9-]+)\]", fields[-2])
        groups = re.findall(r"NS-(\d\d)", fields[-1])
        checks = re.findall(r"V(\d\d)", fields[-1])
        assert sources and groups and checks
        chapters.append((title, fields[1].removeprefix("> "), parts, sources, groups, checks))
    assert len(chapters) == 28
    return chapters


def poster():
    """A3 foldout. Horizontal boundaries separate API traffic from provider calls."""
    global doc
    doc = canvas.Canvas(
        str(PDF / f"NightShift-Map-{lang.upper()}.pdf"), pagesize=(W * 2, H), invariant=1, lang=lang
    )
    doc.setTitle("NightShift · " + loc("System map|Карта системы"))
    doc.setAuthor("NightShift")
    doc.setCreator("NightShift / docs/atlas/render.py")
    a = Draw(
        f"map.{lang}.svg",
        loc("NightShift system map|Карта системы NightShift"),
        0,
        0,
        1680,
        1188,
        W * 2 / 1680,
    )
    B, T, N, L, A = a.box, a.text, a.node, a.rule, a.arrow
    B(0, 0, 1680, 1188, white)
    B(0, 0, 1680, 135, dark)
    a.dot(85, 68, 34, lilac)
    a.dot(98, 56, 30, dark)
    A([(75, 73), (114, 73)], mint, 5)
    T(146, 52, "NightShift", 43, white, "B", "left")
    T(
        148,
        99,
        "SOFTWARE ARCHITECTURE    /    TARGET DESIGN|АРХИТЕКТУРА СИСТЕМЫ    /    ЦЕЛЕВАЯ МОДЕЛЬ",
        19,
        mint,
        "B",
        "left",
    )
    T(
        1630,
        51,
        "One installation, two connected computers|Одна установка, два подключённых компьютера",
        28,
        white,
        "B",
        "right",
    )
    T(
        1630,
        97,
        "Retail     /     F17     /     R9      ·      29.12.2026      ·      " + lang.upper(),
        19,
        lilac,
        "B",
        "right",
    )
    for x, w, idx, t, sub, c in [
        (40, 306, 1, "People|Участники", "Browser access|Через браузер", indigo),
        (
            465,
            565,
            2,
            "NightShift service|Сервис NightShift",
            "Shared site or self-hosted|Общий сайт или своя установка",
            mid,
        ),
        (1148, 492, 3, "Execution|Исполнение", "Separate owner limits|Лимиты каждого владельца", sea),
    ]:
        a.badge(x + 21, 192, idx, c)
        T(x + 56, 178, t, 24, ink, "B", "left", w - 56)
        T(x + 56, 207, sub, 19, dim, "R", "left", w - 56)
        B(x, 242, w, 610, paper, 18)
    # User devices and the client portal.
    B(114, 271, 158, 210, dark, 18)
    B(124, 283, 138, 178, mid, 11)
    B(164, 291, 58, 5, dim, 2)
    T(144, 323, "F17", 21, white, "B", "left")
    for i, w in enumerate((103, 70, 89)):
        B(144, 347 + i * 14, w, 6, lilac, 2)
    B(142, 402, 102, 40, mint, 6)
    T(193, 422, "Run|Запуск", 19)
    T(193, 519, "Maya  /  Initiator|Майя  /  Инициатор", 23, ink)
    T(193, 552, "No AI subscription|Нет подписки на AI", 18, dim, "R")
    N(57, 602, 272, 87, "Team|Команда", "Chat · approvals|Чаты · решения")
    N(57, 721, 272, 98, "Client portal|Портал клиента", "Shared materials|Открытые материалы")
    A([(350, 324), (460, 324)], indigo, 3, True)
    T(405, 298, "HTTPS", 17, indigo)
    A([(460, 626), (350, 626)], indigo, 3)
    T(405, 599, "Events|События", 17, indigo)
    # Internal service layers.
    N(
        485,
        261,
        525,
        92,
        "API   /   Machine gateway|API   /   Шлюз подключений",
        "Actor · commandId · revision|Автор · команда · версия",
        mid,
    )
    for i, (t, s) in enumerate(
        [
            ("Project access|Права проекта", "Team · grants|Команда · права"),
            ("Workflow engine|Движок процессов", "Plans · decisions|Планы · решения"),
            ("Scheduler|Планировщик", "Slots · priority|Слоты · приоритет"),
            ("Accounting|Учёт", "Holds · receipts|Резервы · расход"),
        ]
    ):
        x, y = 485 + (i % 2) * 268, 394 + (i // 2) * 95
        N(x, y, 257, 82, t, s, white)
    for x in (614, 881):
        A([(x, 358), (x, 388)], mid)
        A([(x, 577), (x, 615)], mid)
    N(
        485,
        621,
        525,
        70,
        "One transactional commit|Одна транзакция",
        "Step + lease + budget + outbox|Шаг + назначение + резерв + outbox",
        lilac,
    )
    N(485, 744, 257, 88, "PostgreSQL", "Runs · history|Запуски · история", mid)
    N(753, 744, 257, 88, "Object store|Файлы", "Approved artifacts|Артефакты")
    A([(614, 696), (614, 739)], mid)
    T(881, 718, "References|Ссылки", 17, dim)
    # Two machine-side execution environments. Each has its own adapter.
    for i, (t, s, k) in enumerate(
        [
            (
                "Lee    /    Desktop|Ли    /    Трей",
                "Coding · subscription L|Разработка · подписка L",
                "API + Web",
            ),
            (
                "Jo    /    Headless|Джо    /    Без интерфейса",
                "Independent checks · account J|Проверки · аккаунт J",
                "QA + CI",
            ),
        ]
    ):
        y = 261 + i * 213
        B(1168, y, 452, 194, white, 14, line, 2)
        B(1190, y + 25, 66, 47, mid, 6)
        if not i:
            L(1223, y + 72, 1223, y + 83, mid, 5)
            L(1203, y + 83, 1243, y + 83, mid, 5)
            L(1203, y + 42, 1240, y + 42, mint, 4)
            L(1203, y + 55, 1227, y + 55, lilac, 4)
        else:
            for j in (0, 1):
                a.dot(1204, y + 40 + j * 17, 4, mint)
                L(1216, y + 40 + j * 17, 1242, y + 40 + j * 17, lilac, 3)
        T(1274, y + 37, t, 22, ink, "B", "left", 327)
        T(1274, y + 70, s, 18, dim, "R", "left", 328)
        N(1187, y + 104, 241, 66, "Isolated task|Изоляция задачи", tone=mint)
        N(1441, y + 104, 159, 66, k, tone=mid)
    N(
        1168,
        715,
        452,
        117,
        "Local adapters on each host|Адаптеры на каждой машине",
        "AI · Git · Jira · CI · MCP",
        sea,
    )
    A([(1036, 310), (1143, 310)], sea, 3, True)
    T(1089, 284, "Jobs|Задания", 17, sea)
    L(1089, 535, 1089, 310, sea, 3)
    A([(1089, 535), (1143, 535)], sea, 3, True)
    T(1089, 562, "Events|События", 17, sea)
    a.dot(1089, 310, 5, sea)
    # The bottom external links originate on the host side.
    A([(1394, 837), (1394, 895), (1260, 895), (1260, 926)], sea)
    A([(1394, 895), (1528, 895), (1528, 926)], sea)
    N(1148, 932, 231, 106, "Models|Модели", "Local / Provider|На ПК / API", mid)
    N(1395, 932, 245, 106, "Integrations|Интеграции", "GitHub · Jira · CI", mid)
    B(40, 880, 990, 158, dark, 15)
    T(67, 913, "WHEN NO EXECUTOR IS AVAILABLE|КОГДА НЕТ ДОСТУПНЫХ ИСПОЛНИТЕЛЕЙ", 18, mint, "B", "left")
    for i, t in enumerate(
        [
            "Save input|Принять команду",
            "Apply rules|Применить правила",
            "Queue AI step|AI ждёт в очереди",
            "Recheck + run|Проверить и начать",
        ]
    ):
        x = 65 + i * 244
        N(x, 944, 208, 65, t, tone=(mint if i == 3 else white))
        if i:
            A([(x - 32, 977), (x - 5, 977)], mint)
    L(40, 1075, 1640, 1075, line)
    T(
        43,
        1114,
        "Design proposal. Only local adapters call models and project integrations.|Проектное предложение. Только локальные адаптеры обращаются к моделям и интеграциям проекта.",
        21,
        ink,
        "B",
        "left",
        1575,
    )
    T(
        43,
        1151,
        "docs/design.md  ·  docs/architecture/engine.md  ·  workers.md  ·  storage.md  ·  routing.md  ·  pricing.md",
        17,
        dim,
        "R",
        "left",
    )
    a.end()
    doc.showPage()
    doc.save()


if __name__ == "__main__":
    os.environ.setdefault("SOURCE_DATE_EPOCH", "1798545600")
    for lang in ["en", "ru"]:
        out = PDF / f"NightShift-Architecture-{lang.upper()}.pdf"
        doc = canvas.Canvas(str(out), pagesize=A4, pageCompression=1, invariant=1, lang=lang)
        doc.setTitle("NightShift · " + loc("Software architecture|Архитектура программной системы"))
        doc.setAuthor("NightShift")
        doc.setCreator("NightShift / docs/atlas/render.py")
        pages = read_chapters(lang)
        mapping = [p[3:] for p in pages]
        if lang == "en":
            english_mapping = mapping
        elif mapping != english_mapping:
            raise ValueError("Source and exercise references differ between editions.")
        cover()
        contents(pages)
        for i, page in enumerate(pages, 1):
            chapter(i, page)
        for a in [0, 1]:
            appendix(a, pages)
        doc.save()
        print(out.relative_to(ROOT))
        poster()
