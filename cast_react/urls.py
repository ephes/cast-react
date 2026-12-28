"""Optional addresses of the theme. A site includes them to serve the first pictures of a post itself."""

from django.urls import path

from cast_react.views import picture, poster

app_name = "cast_react"

urlpatterns = [
    path("picture/<int:image_id>/<str:name>", picture, name="picture"),
    path("poster/<int:video_id>/<str:name>", poster, name="poster"),
]
