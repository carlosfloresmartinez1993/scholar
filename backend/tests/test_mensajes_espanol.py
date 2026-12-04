"""The messages a person can see come in Spanish (login, sesión, permisos, usuarios)."""
from tests.conftest import PASSWORD, login

API = "/api/v1"


async def test_login_and_session_messages_are_in_spanish(client, seed):
    bad = await client.post(f"{API}/auth/login", data={"username": "admin@inue.edu.mx", "password": "otra-cosa"})
    assert bad.status_code == 400 and bad.json()["detail"] == "Correo o contraseña incorrectos"
    no_session = await client.get(f"{API}/students")
    assert no_session.status_code == 401 and no_session.json()["detail"] == "Inicia sesión para continuar"


async def test_permission_and_user_messages_are_in_spanish(client, seed):
    await login(client)
    me = (await client.get(f"{API}/auth/me")).json()
    dup = await client.post(f"{API}/users", json={
        "email": me["email"], "full_name": "Otro", "role": "direccion", "password": PASSWORD})
    assert dup.status_code == 409 and dup.json()["detail"] == "Este correo ya está registrado"
    # staff can not open the student portal
    portal = await client.get(f"{API}/portal/me")
    assert portal.status_code == 403 and portal.json()["detail"] == "No tienes permiso para hacer esto"
