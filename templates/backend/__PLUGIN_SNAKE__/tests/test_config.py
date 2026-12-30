from django.test import SimpleTestCase
from django.urls import resolve
from rest_framework.test import APIRequestFactory, force_authenticate

from care.users.models import User


class ConfigTests(SimpleTestCase):
    url = "/api/__PLUGIN_SNAKE__/config/"

    def test_requires_authentication(self):
        request = APIRequestFactory().get(self.url)
        response = resolve(self.url).func(request)
        self.assertIn(response.status_code, (401, 403))

    def test_returns_only_client_settings(self):
        request = APIRequestFactory().get(self.url)
        force_authenticate(request, user=User())
        for enabled in (False, True):
            config = {
                "__PLUGIN_PREFIX___ENABLED": enabled,
                "__PLUGIN_PREFIX___SECRET": "private",
            }
            with self.settings(PLUGIN_CONFIGS={"__PLUGIN_SNAKE__": config}):
                response = resolve(self.url).func(request)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.data, {"enabled": enabled})
