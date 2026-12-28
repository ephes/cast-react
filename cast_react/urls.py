"""Optional addresses of the theme. A site includes them to serve large cover pictures itself."""

from django.urls import path

from cast_react.views import cover

app_name = "cast_react"

urlpatterns = [
    path("cover/<int:image_id>/<str:name>", cover, name="cover"),
]
