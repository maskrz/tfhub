# FE-GROUP-001 Zarządzanie grupami treningowymi

Administrator otwiera „Grupy treningowe” w menu „Administracja”. Widok pokazuje
nazwę grupy, trenera głównego, pozostałych trenerów i liczbę aktywnych zawodników oraz umożliwia lokalne
wyszukiwanie. Dodawanie i edycja odbywają się w dialogu z nazwą grupy, listą
trenerów (konta z rolą COACH) i wyborem dokładnie jednego trenera głównego.
Wszyscy trenerzy grupy mają te same uprawnienia; trener główny oznacza
odpowiedzialność za grupę.

Usunięcie (ikona kosza w wierszu) wymaga potwierdzenia, które opisuje skutki. Dla grupy powiązanej z innymi danymi
(`canDelete: false`) kosz jest nieaktywny, a pod tabelą jest wyjaśnienie. Jeśli powiązanie powstało w międzyczasie,
widok pokazuje błąd bez zmiany danych. Dostępne są stany ładowania,
pustej listy, błędu i sukcesu. Kontrakt backendu opisuje
[UC-406](../../backend/use-cases/UC-406-training-group-management.md).
