"""Profesores con fotografía: the teacher puts it from Mi perfil, staff sees it and
can change or remove it from Profesores."""
from tests.conftest import login
from tests.test_roles import _client_for, _user

API = "/api/v1"
PNG = (b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00"
       b"\x1f\x15\xc4\x89\x00\x00\x00\rIDATx\x9cc\xf8\x0f\x00\x00\x01\x01\x00\x05\x18\xd8N\x00\x00"
       b"\x00\x00IEND\xaeB`\x82")


async def test_teacher_photo(client, seed, tmp_path, monkeypatch):
    from app.core.config import settings
    monkeypatch.setattr(settings, "UPLOADS_DIR", str(tmp_path))
    await login(client)
    teacher = await _user(client, "maestra@inue.edu.mx", "docente", [str(seed["campus"].id)])
    assert teacher.get("has_photo") is False

    async with _client_for("maestra@inue.edu.mx") as c:
        bad = await c.post(f"{API}/users/me/photo", files={"file": ("x.txt", b"hola", "text/plain")})
        assert bad.status_code in (400, 415, 422)
        mine = await c.post(f"{API}/users/me/photo", files={"file": ("foto.png", PNG, "image/png")})
        assert mine.status_code == 200, mine.text
        assert mine.json()["has_photo"] is True
        assert (await c.get(f"{API}/auth/me")).json()["has_photo"] is True

    seen = await client.get(f"{API}/users/{teacher['id']}/photo")
    assert seen.status_code == 200 and seen.content == PNG
    listed = {t["id"]: t for t in (await client.get(f"{API}/teachers")).json()}
    assert listed[teacher["id"]]["has_photo"] is True

    # staff changes it from Profesores, and can remove it
    changed = await client.post(f"{API}/teachers/{teacher['id']}/photo",
                                files={"file": ("otra.png", PNG, "image/png")})
    assert changed.status_code == 200 and changed.json()["has_photo"] is True
    removed = await client.delete(f"{API}/teachers/{teacher['id']}/photo")
    assert removed.json()["has_photo"] is False
    assert (await client.get(f"{API}/users/{teacher['id']}/photo")).status_code == 404
